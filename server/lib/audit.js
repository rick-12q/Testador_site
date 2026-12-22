import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import AxeModule from '@axe-core/playwright';
import { ColorBook, VISION, emulateVision } from './colors.js';
import { DEVICES, deviceContext, launchBrowser } from './browser.js';
import { Frontier, blockedByRobots, readSiteFiles } from './discovery.js';
import { AppError } from './errors.js';
import { IssueList, addAxeIssues, addPageIssues, addSiteIssues, countBySeverity } from './issues.js';
import { LighthouseRunner } from './lighthouse.js';
import { checkLinks } from './links.js';
import { calmHeavyAnimation, collectPage, findFaintFields, findOverflow, findTinyText, scrollThrough } from './probes.js';
import { checkSecurity } from './security.js';
import { cleanUrl, displayPath, isLocalUrl, pageKey, sameSite, scopeOf, templateOf } from './urls.js';

const AxeBuilder = AxeModule.default ?? AxeModule;
const require = createRequire(import.meta.url);
const axeSource = `${await fs.readFile(require.resolve('axe-core/axe.min.js'), 'utf8')}\n;axe.configure({locale:${await fs.readFile(require.resolve('axe-core/locales/pt_BR.json'), 'utf8')}});`;

export const PRESETS = {
  rapido: { maxPages: 5, lighthousePages: 1, lighthouseDevices: ['mobile'], checkLinks: true },
  completo: { maxPages: 30, lighthousePages: 4, lighthouseDevices: ['mobile', 'desktop'], checkLinks: true },
  total: { maxPages: 500, lighthousePages: 10, lighthouseDevices: ['mobile', 'desktop'], checkLinks: true },
};

const clamp = (value, min, max, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.min(max, Math.max(min, Math.round(Number(value)))) : fallback);

export function resolveOptions(input = {}) {
  const preset = PRESETS[input.preset] ? input.preset : 'total';
  const base = PRESETS[preset];
  const devices = Array.isArray(input.lighthouseDevices) ? input.lighthouseDevices.filter((d) => ['mobile', 'desktop'].includes(d)) : [];
  return {
    preset,
    maxPages: clamp(input.maxPages, 1, 1000, base.maxPages),
    lighthousePages: clamp(input.lighthousePages, 0, 100, base.lighthousePages),
    lighthouseDevices: devices.length ? devices : base.lighthouseDevices,
    checkLinks: input.checkLinks ?? base.checkLinks,
    exclude: (Array.isArray(input.exclude) ? input.exclude : []).map((s) => String(s).trim()).filter(Boolean).slice(0, 50),
    wholeDomain: Boolean(input.wholeDomain),
    onlyUrls: Array.isArray(input.onlyUrls) && input.onlyUrls.length ? input.onlyUrls.map(String).slice(0, 100) : null,
  };
}

const NAV_ERRORS = [
  [/ERR_NAME_NOT_RESOLVED|ENOTFOUND/, 'O domínio não existe ou não foi encontrado. Confira se o endereço está certo.'],
  [/ERR_CONNECTION_REFUSED/, 'O servidor recusou a conexão. Se o site é local, confira se ele está rodando e a porta.'],
  [/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/, 'Este computador está sem conexão com a internet.'],
  [/ERR_CERT|ERR_SSL/, 'A conexão segura falhou por causa do certificado do site.'],
  [/ERR_TOO_MANY_REDIRECTS/, 'O site entrou em um ciclo de redirecionamentos.'],
  [/ERR_CONNECTION_(RESET|CLOSED|TIMED_OUT)|ERR_EMPTY_RESPONSE|Timeout/i, 'O site não respondeu a tempo.'],
];
export const explainError = (error) => NAV_ERRORS.find(([re]) => re.test(error.message))?.[1] ?? error.message.split('\n')[0];

function watch(page) {
  const log = { consoleErrors: new Set(), pageErrors: new Set(), failedRequests: new Map(), heavy: new Map() };
  page.on('console', (m) => {
    // "Failed to load resource" já entra, com a URL, em failedRequests.
    if (m.type() === 'error' && !/^Failed to load resource/i.test(m.text())) log.consoleErrors.add(m.text().slice(0, 400));
  });
  page.on('pageerror', (e) => log.pageErrors.add(String(e.message).slice(0, 400)));
  page.on('response', (r) => {
    const request = r.request();
    if (request.isNavigationRequest()) return;
    if (r.status() >= 400 && sameSite(r.url(), page.url())) log.failedRequests.set(r.url(), { url: r.url(), status: r.status() });
    if (request.resourceType() === 'image') {
      const bytes = Number(r.headers()['content-length'] ?? 0);
      if (bytes > 500 * 1024) log.heavy.set(r.url(), { url: r.url(), bytes });
    }
  });
  return log;
}

async function open(page, url) {
  let response = null;
  page.once('response', (r) => { response ??= r; });
  try {
    response = (await page.goto(url, { waitUntil: 'load', timeout: 40000 })) ?? response;
  } catch (error) {
    // Página que carregou mas tem algo pendurado (vídeo, chat) ainda pode ser avaliada.
    const usable = /Timeout/i.test(error.message) && page.url() !== 'about:blank' && (await page.evaluate(() => document.body?.childElementCount > 0).catch(() => false));
    if (!usable) throw error;
  }
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  return response;
}

async function capture(page, dir, file) {
  const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0));
  const { width, height: view } = page.viewportSize();
  const options = { path: path.join(dir, file), type: 'jpeg', quality: 72, animations: 'disabled', scale: 'css', timeout: 20000 };
  // Acima de ~16 mil pixels o Chromium devolve imagem em branco.
  if (height > 12000) await page.screenshot({ ...options, fullPage: true, clip: { x: 0, y: 0, width, height: 12000 } });
  else await page.screenshot({ ...options, fullPage: height > view });
}

/**
 * Executa a auditoria: descobre as páginas, avalia cada uma, roda Lighthouse nas representativas,
 * confere links e segurança. `onProgress` recebe o estado para a interface.
 */
export async function runAudit({ id, project, options, dir, signal, onProgress = () => {} }) {
  const started = Date.now();
  await fs.mkdir(dir, { recursive: true });
  const issues = new IssueList();
  const warnings = [];
  const colors = new ColorBook();
  const vision = [];
  let heavy3d = 0;
  const pages = [];
  const linksByPage = new Map();
  const statuses = new Map();
  const live = new Map();
  const report = (phase, message, extra = {}) => onProgress({ phase, message, pages: [...live.values()], ...extra });

  report('start', 'Abrindo o navegador');
  const browser = await launchBrowser();
  const lh = new LighthouseRunner();
  const stop = () => {
    browser.close().catch(() => {});
    lh.close();
  };
  signal?.addEventListener('abort', stop, { once: true });

  try {
    signal?.throwIfAborted();
    const desktop = DEVICES.find((d) => d.id === 'desktop');
    const desktopCtx = await browser.newContext(deviceContext(desktop));
    const mobileCtxs = await Promise.all(DEVICES.filter((d) => d.audit && d.kind !== 'desktop').map(async (d) => ({ device: d, ctx: await browser.newContext(deviceContext(d)) })));
    const request = desktopCtx.request;

    report('discover', 'Verificando se o site responde');
    const probe = await desktopCtx.newPage();
    let home;
    try {
      const res = await open(probe, project.url);
      if (res && res.status() >= 400) throw new AppError(`O endereço respondeu com erro ${res.status()}. Confira a URL ou se o site está no ar.`);
      home = cleanUrl(probe.url());
      if (!home) throw new AppError('O endereço não abriu uma página da web.');
      if (!sameSite(home, project.url)) warnings.push(`O endereço redireciona para ${home}. O teste seguiu nesse domínio.`);
      if (/just a moment|attention required|um momento/i.test(await probe.title())) warnings.push('O site exibiu uma verificação contra robôs. Os resultados podem ser dessa tela, não do site.');
    } catch (error) {
      if (signal?.aborted || error instanceof AppError) throw error;
      throw new AppError(explainError(error));
    } finally {
      await probe.close().catch(() => {});
    }

    report('discover', 'Procurando páginas no sitemap');
    const scope = options.wholeDomain || options.onlyUrls ? '/' : scopeOf(home);
    const files = await readSiteFiles(request, home, scope);
    if (files.rebased) warnings.push('O sitemap aponta para outro domínio. Os mesmos caminhos foram testados neste endereço.');
    const frontier = new Frontier(home, { exclude: options.exclude, scope });
    if (options.onlyUrls) {
      for (const u of options.onlyUrls) frontier.add(u, { source: 'link' });
      if (!frontier.known.size) throw new AppError('Nenhum dos endereços escolhidos pertence a este site.');
    } else {
      const saved = frontier.exclude;
      frontier.exclude = [];
      frontier.add(home, { source: 'home' });
      frontier.exclude = saved;
      for (const u of files.sitemapUrls) frontier.add(u, { depth: 1, source: 'sitemap' });
    }

    let index = 0;
    async function auditPage(entry, n) {
      const cell = { url: entry.url, path: displayPath(entry.url), state: 'running', worst: null };
      live.set(entry.key, cell);
      const update = () => report('pages', `Testando ${cell.path}`, { found: frontier.known.size });
      update();
      const page = await desktopCtx.newPage();
      const record = { url: entry.url, path: cell.path, depth: entry.depth, ok: false, status: null, title: '', description: null, sources: [], screenshots: [], lighthouse: {}, issueCount: 0, worst: null, error: null };
      try {
        const log = watch(page);
        const t0 = Date.now();
        const response = await open(page, entry.url);
        record.loadMs = Date.now() - t0;
        record.status = response?.status() ?? null;
        statuses.set(entry.key, record.status ?? 200);
        const type = response?.headers()['content-type'] ?? 'text/html';
        if (!/html|xml/i.test(type)) return live.delete(entry.key);

        const final = cleanUrl(page.url());
        if (!final || !sameSite(final, home)) {
          frontier.skip(entry.url, `Redireciona para fora do site (${final ?? page.url()})`);
          return live.delete(entry.key);
        }
        if (!frontier.claim(final, entry)) {
          frontier.skip(entry.url, `Redireciona para ${displayPath(final)}, já testada`);
          return live.delete(entry.key);
        }
        record.url = cell.url = final;
        record.path = cell.path = displayPath(final);

        if (record.status >= 400) {
          record.error = `Respondeu com erro ${record.status}`;
          issues.add({ id: 'page-error', category: 'Estabilidade', severity: record.status >= 500 ? 'critical' : 'serious', title: 'Página com erro', description: 'O endereço existe no site ou no sitemap, mas não abre.', fix: 'Restaure a página, redirecione o endereço ou retire as referências a ele.', page: final, evidence: [{ detail: `HTTP ${record.status}` }] });
          pages.push(record);
          return;
        }

        await page.evaluate(scrollThrough).catch(() => {});
        if (await page.evaluate(calmHeavyAnimation).catch(() => false)) heavy3d++;
        const data = await page.evaluate(collectPage);
        for (const link of data.links) if (!options.onlyUrls) frontier.add(link.href, { depth: entry.depth + 1, base: final });
        linksByPage.set(final, data.links);

        try {
          // Modo legado: não avalia iframes de terceiros (YouTube, mapas), que o dono do site não pode corrigir.
          const axe = await new AxeBuilder({ page, axeSource }).setLegacyMode(true).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
          addAxeIssues(issues, final, axe.violations);
          colors.add(final, axe);
          record.axe = { violations: axe.violations.length, passes: axe.passes.length, review: axe.incomplete.length };
        } catch (error) {
          if (signal?.aborted) throw error;
          record.axe = null;
          warnings.push(`Acessibilidade não avaliada em ${record.path}: ${error.message.split('\n')[0]}`);
        }

        const faintFields = await page.evaluate(findFaintFields).catch(() => []);
        const overflow = [];
        const shoot = async (target, device) => {
          const found = await target.evaluate(findOverflow, device.width).catch(() => null);
          if (found) overflow.push({ ...found, device: device.name, kind: device.kind, width: device.width });
          const file = `p${n}-${device.id}.jpg`;
          await capture(target, dir, file).then(
            () => record.screenshots.push({ device: device.id, name: device.name, width: device.width, height: device.height, file }),
            (error) => { if (signal?.aborted) throw error; },
          );
        };
        if (n === 0) await page.screenshot({ path: path.join(dir, 'capa.jpg'), type: 'jpeg', quality: 70, scale: 'css' }).catch(() => {});
        if (n === 0) {
          for (const v of VISION) {
            try {
              const cdp = await emulateVision(page, v.type);
              await page.screenshot({ path: path.join(dir, `visao-${v.id}.jpg`), type: 'jpeg', quality: 70, scale: 'css' });
              await emulateVision(page, null);
              await cdp.detach();
              vision.push({ id: v.id, name: v.name, file: `visao-${v.id}.jpg` });
            } catch (error) {
              if (signal?.aborted) throw error;
            }
          }
        }
        // Home e páginas principais em todas as telas; as demais em celular e computador.
        const full = n < 8;
        for (const device of DEVICES.filter((d) => d.audit && d.kind === 'desktop' && (full || d.id === 'desktop'))) {
          await page.setViewportSize({ width: device.width, height: device.height });
          await page.waitForTimeout(200);
          await shoot(page, device);
        }

        let tinyText = [];
        for (const { device, ctx } of mobileCtxs.filter((m) => full || m.device.id === 'mobile')) {
          signal?.throwIfAborted();
          const mobile = await ctx.newPage();
          try {
            await open(mobile, final);
            await mobile.evaluate(scrollThrough).catch(() => {});
            await mobile.evaluate(calmHeavyAnimation).catch(() => {});
            await shoot(mobile, device);
            if (device.id === 'mobile' && data.viewport) tinyText = await mobile.evaluate(findTinyText);
          } catch (error) {
            if (signal?.aborted) throw error;
            warnings.push(`${record.path} não abriu em ${device.name}: ${explainError(error)}`);
          } finally {
            await mobile.close().catch(() => {});
          }
        }

        addPageIssues(issues, final, data, {
          homeUrl: home,
          overflow,
          tinyText,
          faintFields,
          consoleErrors: [...log.consoleErrors].slice(0, 10),
          pageErrors: [...log.pageErrors].slice(0, 10),
          failedRequests: [...log.failedRequests.values()].slice(0, 20),
          heavy: [...log.heavy.values()].slice(0, 20),
        });
        Object.assign(record, { ok: true, title: data.title, description: data.description, h1: data.h1, lang: data.lang, canonical: data.canonical, words: data.words, imageCount: data.imageCount, linkCount: data.links.length, requests: data.requests, timing: data.timing, generator: data.generator });
        record.blockedByRobots = blockedByRobots(files.robotsRules, final);
        pages.push(record);
      } catch (error) {
        if (signal?.aborted) throw error;
        record.error = explainError(error);
        statuses.set(entry.key, 0);
        issues.add({ id: 'page-error', category: 'Estabilidade', severity: 'critical', title: 'Página com erro', description: 'O endereço existe no site ou no sitemap, mas não abre.', fix: 'Restaure a página, redirecione o endereço ou retire as referências a ele.', page: record.url, evidence: [{ detail: record.error }] });
        pages.push(record);
      } finally {
        await page.close().catch(() => {});
        if (live.has(entry.key)) {
          const own = issues.toArray().filter((i) => i.pages.includes(record.url));
          cell.state = record.ok ? 'done' : 'error';
          cell.worst = own[0]?.severity ?? null;
          update();
        }
        record.entry = entry;
      }
    }

    // Cada página visitada pode revelar outras: os trabalhadores continuam enquanto houver fila ou visita em andamento.
    let running = 0;
    await new Promise((resolve, reject) => {
      let failed = false;
      const pump = () => {
        if (failed) return;
        if (signal?.aborted) { failed = true; return reject(signal.reason); }
        // A home vai sozinha primeiro: é ela que revela o resto do site.
        while (running < (index === 0 ? 1 : 3) && live.size < options.maxPages) {
          if (index === 1 && running) break;
          const entry = frontier.next();
          if (!entry) break;
          running++;
          auditPage(entry, index++).then(() => { running--; pump(); }, (error) => { failed = true; reject(error); });
        }
        if (!running) resolve();
      };
      pump();
    });
    signal?.throwIfAborted();

    for (const p of pages) {
      p.sources = [...(frontier.known.get(p.entry.key)?.sources ?? p.entry.sources)];
      p.key = pageKey(p.url);
      delete p.entry;
    }
    pages.sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));
    const homeFirst = pages.findIndex((p) => p.key === pageKey(home));
    if (homeFirst > 0) pages.unshift(...pages.splice(homeFirst, 1));

    const usable = pages.filter((p) => p.ok);
    if (!usable.length) throw new AppError(pages[0]?.error ? `Nenhuma página pôde ser testada. ${pages[0].error}` : 'Nenhuma página pôde ser testada.');

    if (heavy3d) warnings.push(`${heavy3d === 1 ? 'Uma página tem' : `${heavy3d} páginas têm`} animação em canvas ou 3D. O navegador de teste não usa placa de vídeo, então a nota de desempenho pode sair pior do que em um computador ou celular comum.`);

    // Uma página de cada modelo antes de repetir modelos.
    const seenTemplates = new Set();
    const [first, repeated] = [[], []];
    for (const p of usable) (seenTemplates.has(templateOf(p.url)) ? repeated : (seenTemplates.add(templateOf(p.url)), first)).push(p);
    const targets = [...first, ...repeated].slice(0, heavy3d ? Math.min(3, options.lighthousePages) : options.lighthousePages);
    // Em site com 3D cada execução leva perto de um minuto: a home roda nos dois aparelhos, as demais só no celular.
    const devicesFor = (p) => (heavy3d && p !== targets[0] ? options.lighthouseDevices.slice(0, 1) : options.lighthouseDevices);
    const runs = targets.flatMap((p) => devicesFor(p).map((device) => ({ p, device })));
    for (const [i, { p, device }] of runs.entries()) {
      signal?.throwIfAborted();
      report('lighthouse', `Lighthouse ${device === 'mobile' ? 'no celular' : 'no computador'}: ${p.path}`, { found: frontier.known.size, done: i, total: runs.length });
      try {
        const { findings, ...result } = await lh.run(p.url, device);
        p.lighthouse[device] = result;
        for (const f of findings) issues.add({ ...f, page: p.url, source: 'lighthouse', evidence: f.evidence.map((e) => ({ ...e, detail: `${device === 'mobile' ? 'Celular' : 'Computador'}: ${e.detail}` })) });
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        p.lighthouse[device] = { error: error.message.split('\n')[0] };
        warnings.push(`Lighthouse não avaliou ${p.path} (${device === 'mobile' ? 'celular' : 'computador'}): ${error.message.split('\n')[0]}`);
      }
    }
    await lh.close();

    let links = { found: 0, checked: 0, inconclusive: 0, broken: [], skipped: true };
    if (options.checkLinks) {
      report('links', 'Conferindo links', { found: frontier.known.size });
      links = await checkLinks(request, home, linksByPage, statuses, { signal, onProgress: (done, total) => done % 10 === 0 && report('links', 'Conferindo links', { found: frontier.known.size, done, total }) });
    }

    report('security', 'Verificando segurança', { found: frontier.known.size });
    const security = await checkSecurity(request, home, scope);
    if (security.error) warnings.push(`Segurança não verificada: ${security.error}`);
    for (const c of security.checks) if (!c.ok) issues.add({ id: 'sec-' + c.id, category: 'Segurança', severity: c.severity, title: c.name, description: c.detail, fix: c.fix, source: 'security' });

    const pending = [...frontier.waiting.values()];
    const crawl = {
      found: pages.length + pending.length, // sem redirecionamentos nem endereços que saem do site
      tested: pages.length,
      complete: pending.length === 0 && !options.onlyUrls,
      sitemapCount: files.sitemapUrls.length,
      sitemapFiles: files.sitemapFiles,
      hasRobots: files.hasRobots,
      pending: pending.slice(0, 500).map((e) => e.url),
      skipped: [...frontier.skipped.values()],
    };
    if (options.onlyUrls) addSiteIssues(issues, [], { hasRobots: true, sitemapFiles: ['-'] }, links, crawl);
    else addSiteIssues(issues, pages, scope === '/' ? files : { ...files, hasRobots: true }, links, crawl); // robots.txt só vale na raiz do domínio

    const list = issues.toArray();
    const palette = { ...colors.result(), vision };
    const contrastIssue = list.find((i) => i.id === 'axe-color-contrast');
    if (contrastIssue) {
      const swaps = palette.pairs.filter((p) => !p.ok && p.suggestion).slice(0, 12).map((p) => `texto ${p.fg} sobre ${p.bg} (contraste ${p.ratio}, mínimo ${p.required}): use ${p.suggestion.fg}`);
      contrastIssue.fix = `Ajuste só a cor do texto, mantendo o tom. Valores mais próximos que passam: ${swaps.join('; ')}. Se a cor vier de uma variável do tema, corrija na variável.`;
    }
    for (const p of pages) {
      const own = list.filter((i) => i.pages.includes(p.url));
      p.issueCount = own.length;
      p.worst = own[0]?.severity ?? null;
    }
    const cover = await fs.access(path.join(dir, 'capa.jpg')).then(() => 'capa.jpg', () => null);
    return {
      version: 2,
      id,
      projectId: project.id,
      projectName: project.name,
      url: home,
      createdAt: new Date(started).toISOString(),
      durationMs: Date.now() - started,
      options,
      title: pages[0].title || project.name,
      cover,
      local: isLocalUrl(home),
      scores: averageScores(pages),
      severity: countBySeverity(list),
      crawl: { ...crawl, scope },
      pages,
      links: { ...links, broken: links.broken.map(({ key, ...b }) => b) },
      security,
      colors: palette,
      issues: list,
      warnings: [...new Set(warnings)].slice(0, 50),
    };
  } finally {
    signal?.removeEventListener('abort', stop);
    await Promise.all([browser.close().catch(() => {}), lh.close()]);
  }
}

/** Média por aparelho das páginas avaliadas pelo Lighthouse. */
export function averageScores(pages) {
  const out = {};
  for (const device of ['mobile', 'desktop']) {
    const runs = pages.map((p) => p.lighthouse?.[device]?.scores).filter(Boolean);
    if (!runs.length) continue;
    out[device] = {};
    for (const key of ['performance', 'accessibility', 'best-practices', 'seo']) {
      const values = runs.map((r) => r[key]).filter((v) => v !== undefined);
      if (values.length) out[device][key] = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    }
  }
  return out;
}

export function summarize(result) {
  return {
    id: result.id,
    createdAt: result.createdAt,
    url: result.url,
    durationMs: result.durationMs,
    preset: result.options.onlyUrls ? 'paginas' : result.options.preset,
    scores: result.scores.mobile ?? result.scores.desktop ?? {},
    scoresByDevice: result.scores,
    issueCount: result.issues.length,
    severity: result.severity,
    pageCount: result.pages.length,
    foundCount: result.crawl.found,
    partial: Boolean(result.options.onlyUrls),
    cover: result.cover,
    mobileCover: result.pages[0]?.screenshots.find((s) => s.device === 'mobile')?.file ?? null,
    contrast: { failing: result.colors.failing, total: result.colors.pairs.length, worst: result.colors.pairs.filter((p) => !p.ok).slice(0, 5).map(({ fg, bg, ratio }) => ({ fg, bg, ratio })) },
    top: result.issues.slice(0, 4).map(({ id, title, severity }) => ({ id, title, severity })),
    diff: result.diff ? { fresh: result.diff.fresh.length, fixed: result.diff.fixed.length } : null,
  };
}
