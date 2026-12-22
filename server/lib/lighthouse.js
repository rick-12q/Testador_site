import lighthouse, { desktopConfig } from 'lighthouse';
import { freePort, launchBrowser } from './browser.js';

const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];
const METRICS = ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index'];
// Já verificados em todas as páginas pelas outras sondas: repetir aqui duplicaria o problema na lista.
const COVERED = new Set(['document-title', 'meta-description', 'image-alt', 'errors-in-console', 'is-on-https', 'redirects-http', 'canonical', 'http-status-code', 'is-crawlable', 'viewport', 'font-size', 'structured-data', 'html-has-lang',
  'bf-cache', // o navegador de teste sempre roda com esse cache desligado
  'largest-contentful-paint-element', // só informa qual é o elemento, não é um defeito
]);
const PLAIN_METRIC = { 'first-contentful-paint': 'Primeiro conteúdo na tela (FCP)', 'largest-contentful-paint': 'Conteúdo principal na tela (LCP)', 'total-blocking-time': 'Tempo sem responder a toques (TBT)', 'cumulative-layout-shift': 'Elementos que pulam de lugar (CLS)', 'speed-index': 'Rapidez do preenchimento da tela (SI)' };
// Melhorias opcionais: não podem competir com defeitos no topo da lista.
const OPTIONAL = new Set(['uses-passive-event-listeners', 'uses-rel-preconnect', 'legacy-javascript', 'valid-source-maps', 'unsized-images']);
const LABEL = { performance: 'Desempenho', 'best-practices': 'Boas práticas', seo: 'SEO' };

const linkIn = (md = '') => md.match(/\]\((https?:[^)\s]+)\)/)?.[1] ?? null;
const plain = (md = '') => md.replace(/\s*\[(Saiba|Learn|Veja|Aprenda)[^\]]*\]\([^)]*\)[^.]*\.?/gi, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();

function evidenceFrom(audit) {
  const items = audit.details?.items;
  if (!Array.isArray(items)) return [];
  return items.slice(0, 6).map((item) => {
    const node = item.node ?? item.element;
    const url = typeof item.url === 'string' ? item.url : item.source?.url ?? item.scriptUrl;
    const saved = [item.wastedBytes > 1024 && `${Math.round(item.wastedBytes / 1024)} KB a economizar`, item.wastedMs > 1 && `${Math.round(item.wastedMs)} ms a economizar`].filter(Boolean);
    const detail = [url, ...saved, item.reason, item.description, item.value].filter((x) => typeof x === 'string').join(' — ');
    return { selector: node?.selector ?? '', html: node?.snippet?.slice(0, 300) ?? '', detail: detail.slice(0, 400) };
  }).filter((e) => e.selector || e.detail);
}

export class LighthouseRunner {
  async start() {
    this.port = await freePort();
    this.browser = await launchBrowser({ args: [`--remote-debugging-port=${this.port}`] });
  }

  async close() {
    await this.browser?.close().catch(() => {});
    this.browser = null;
  }

  async run(url, device) {
    if (!this.browser?.isConnected()) await this.start();
    const flags = { port: this.port, output: 'json', logLevel: 'silent', onlyCategories: CATEGORIES, locale: 'pt', maxWaitForLoad: 30000, disableFullPageScreenshot: true, skipAudits: ['bf-cache', 'screenshot-thumbnails'] };
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('O Lighthouse passou de 2 minutos nesta página.')), 120000);
    });
    let output;
    try {
      const run = lighthouse(url, flags, device === 'desktop' ? desktopConfig : undefined);
      run.catch(() => {}); // Se o tempo esgotar, a rejeição tardia não pode derrubar o servidor.
      output = await Promise.race([run, timeout]);
    } catch (error) {
      await this.close(); // Uma execução travada contamina a próxima: recomeça com navegador limpo.
      throw error;
    } finally {
      clearTimeout(timer);
    }
    const { lhr } = output;
    if (lhr.runtimeError?.code && lhr.runtimeError.code !== 'NO_ERROR') throw new Error(lhr.runtimeError.message);

    const scores = {};
    for (const id of CATEGORIES) if (lhr.categories[id]?.score != null) scores[id] = Math.round(lhr.categories[id].score * 100);
    const metrics = {};
    for (const id of METRICS) {
      const a = lhr.audits[id];
      if (a?.numericValue != null) metrics[id] = { title: PLAIN_METRIC[id], display: a.displayValue ?? '', value: a.numericValue, score: a.score };
    }
    // A mesma oportunidade pesa mais em página lenta: em uma nota 95 ela é só um refinamento.
    const slowness = scores.performance >= 90 ? 'minor' : scores.performance >= 50 ? 'moderate' : 'serious';
    const findings = [];
    for (const category of Object.keys(LABEL)) {
      for (const ref of lhr.categories[category]?.auditRefs ?? []) {
        const a = lhr.audits[ref.id];
        if (ref.group === 'hidden' || ref.group === 'metrics' || COVERED.has(ref.id)) continue;
        if (a.score === null || a.score >= 0.9 || !['binary', 'numeric', 'metricSavings'].includes(a.scoreDisplayMode)) continue;
        findings.push({
          id: 'lh-' + ref.id,
          category: LABEL[category],
          severity: OPTIONAL.has(ref.id) ? 'minor' : category === 'performance' ? slowness : 'moderate',
          title: plain(a.title).replace(/`/g, ''),
          description: [plain(a.description), a.displayValue].filter(Boolean).join(' Medido: '),
          helpUrl: linkIn(a.description),
          evidence: evidenceFrom(a),
        });
      }
    }
    return { scores, metrics, findings };
  }
}
