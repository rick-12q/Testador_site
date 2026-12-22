import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { launchBrowser } from './browser.js';
import { buildPrompt } from './prompt.js';
import { SEVERITIES, SEVERITY_LABEL } from './issues.js';
import { auditDir } from './store.js';
import { displayPath } from './urls.js';

const require = createRequire(import.meta.url);
const CATEGORY = { performance: 'Desempenho', accessibility: 'Acessibilidade', 'best-practices': 'Boas práticas', seo: 'SEO' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tone = (n) => (n >= 90 ? 'good' : n >= 50 ? 'warn' : 'bad');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

let fontCache;
const font = () => (fontCache ??= fs.readFile(require.resolve('@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2')).then((b) => b.toString('base64'), () => null));

/** Relatório em um único arquivo HTML, com imagens e fonte embutidas: pode ser publicado ou enviado como está. */
export async function buildReport(audit) {
  const dir = auditDir(audit.projectId, audit.id);
  const image = async (file) => {
    try {
      return `data:image/jpeg;base64,${(await fs.readFile(path.join(dir, path.basename(file)))).toString('base64')}`;
    } catch {
      return null;
    }
  };
  const cover = audit.cover && (await image(audit.cover));
  const shots = (await Promise.all((audit.pages[0]?.screenshots ?? []).map(async (s) => ({ ...s, src: await image(s.file) })))).filter((s) => s.src).sort((a, b) => a.width - b.width);
  const fontData = await font();
  const date = new Date(audit.createdAt).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });

  const scoreRows = Object.entries(audit.scores).map(([device, scores]) => `<tr><th scope="row">${device === 'mobile' ? 'Celular' : 'Computador'}</th>${Object.keys(CATEGORY).map((k) => `<td>${scores[k] === undefined ? '<span class="none">sem nota</span>' : `<span class="score ${tone(scores[k])}">${scores[k]}</span>`}</td>`).join('')}</tr>`).join('');
  const lhPage = audit.pages.find((p) => p.lighthouse?.mobile?.metrics || p.lighthouse?.desktop?.metrics);
  const metrics = lhPage && (lhPage.lighthouse.mobile?.metrics ?? lhPage.lighthouse.desktop.metrics);

  const issueHtml = SEVERITIES.map((severity) => {
    const list = audit.issues.filter((i) => i.severity === severity);
    if (!list.length) return '';
    return `<h3><i class="dot ${severity}"></i>${SEVERITY_LABEL[severity]} <span class="n">${list.length}</span></h3>${list.map((i) => `<article><h4>${esc(i.title)}</h4><p>${esc(i.description)}</p>${i.fix ? `<p class="fix"><b>Como resolver:</b> ${esc(i.fix)}</p>` : ''}<p class="where">${esc(i.category)}. ${i.pages.length ? `${plural(i.pages.length, 'página afetada', 'páginas afetadas')}: ${i.pages.slice(0, 6).map((p) => `<code>${esc(displayPath(p))}</code>`).join(' ')}${i.pages.length > 6 ? ` e mais ${i.pages.length - 6}` : ''}` : 'Vale para o site inteiro.'}</p></article>`).join('')}`;
  }).join('');

  const total = audit.issues.length;
  const urgent = audit.severity.critical + audit.severity.serious;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Relatório de qualidade: ${esc(audit.projectName)}</title>
<style>
${fontData ? `@font-face{font-family:Inter;src:url(data:font/woff2;base64,${fontData}) format("woff2");font-weight:100 900}` : ''}
*{box-sizing:border-box}
body{margin:0;font:400 16px/1.55 Inter,"Segoe UI",sans-serif;color:#1d1d1f;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
main,header>div{max-width:980px;margin:auto;padding:0 32px}
header{background:#1d1d1f;color:#fff;padding:48px 0 40px}
header h1{font-size:44px;line-height:1.05;font-weight:650;margin:0 0 10px;letter-spacing:-.03em;overflow-wrap:anywhere}
header p{margin:0;color:#d2d2d7}header a{color:#fff;overflow-wrap:anywhere}
.lead{font-size:20px;line-height:1.45;max-width:62ch;margin:36px 0 0}
h2{font-size:26px;letter-spacing:-.02em;font-weight:650;margin:52px 0 14px}h3{font-size:18px;margin:30px 0 6px;display:flex;align-items:center;gap:9px}.n{color:#5a6178;font-weight:400}
h4{font-size:16px;margin:0 0 3px}p{margin:0 0 6px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:10px 12px 10px 0;border-bottom:1px solid #dce0ea;vertical-align:top;font-size:15px}thead th{color:#5a6178;font-weight:500;font-size:14px}
.wrap{overflow-x:auto}
.score{font-size:30px;line-height:1;letter-spacing:-.03em;font-weight:650}.good{color:#0b7046}.warn{color:#965200}.bad{color:#bf2430}.none{color:#5a6178}
.dot{width:11px;height:11px;border-radius:50%;display:inline-block;flex:none}.critical{background:#bf2430}.serious{background:#d9622b}.moderate{background:#d9a21b}.minor{background:#8d95ac}
article{padding:14px 0;border-bottom:1px solid #dce0ea;break-inside:avoid}.fix{color:#2b3148}.where{color:#5a6178;font-size:14px}
code{font:13px ui-monospace,Consolas,monospace;background:#eef0f6;padding:1px 5px;border-radius:4px;overflow-wrap:anywhere}
.cover{width:100%;display:block;border:1px solid #dce0ea;border-radius:8px;margin-top:36px}
.shots{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-end}.shots figure{margin:0;break-inside:avoid}.shots img{display:block;object-fit:cover;object-position:top;border:1px solid #cfd4e2;border-radius:8px}figcaption{font-size:14px;color:#5a6178;margin-top:6px}
footer{margin:56px 0 40px;color:#5a6178;font-size:14px;max-width:75ch}
@page{size:A4;margin:14mm 0}@page:first{margin-top:0}
@media print{body{font-size:14px}h2{break-after:avoid;margin-top:36px}h3{break-after:avoid}tr{break-inside:avoid}.cover{max-height:110mm;object-fit:cover;object-position:top}}
@media(max-width:600px){main,header>div{padding:0 18px}header h1{font-size:34px}.score{font-size:24px}}
</style></head><body>
<header><div><h1>${esc(audit.projectName)}</h1><p><a href="${esc(audit.url)}">${esc(audit.url)}</a></p><p>Teste de ${esc(date)}</p></div></header>
<main>
<p class="lead">${plural(audit.pages.length, 'página testada', 'páginas testadas')}${audit.crawl.found > audit.pages.length ? ` de ${audit.crawl.found} encontradas` : ''}. ${total ? `${plural(total, 'problema encontrado', 'problemas encontrados')}, ${urgent ? `${urgent} ${urgent === 1 ? 'pede' : 'pedem'} atenção primeiro` : 'nenhum grave'}.` : 'Nenhum problema encontrado pelas verificações automáticas.'}</p>
${cover ? `<img class="cover" src="${cover}" alt="Página inicial de ${esc(audit.projectName)}">` : ''}
${scoreRows ? `<h2>Notas do Lighthouse</h2><div class="wrap"><table><thead><tr><th></th>${Object.values(CATEGORY).map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${scoreRows}</tbody></table></div><p class="where">De 0 a 100. A partir de 90 é bom, abaixo de 50 é ruim. Média das páginas avaliadas.</p>` : ''}
${metrics ? `<h2>Velocidade da página ${esc(lhPage.path)}</h2><table><tbody>${Object.values(metrics).map((m) => `<tr><th scope="row">${esc(m.title)}</th><td class="${m.score >= 0.9 ? 'good' : m.score >= 0.5 ? 'warn' : 'bad'}">${esc(m.display)}</td></tr>`).join('')}</tbody></table>` : ''}
${audit.diff ? `<h2>Desde o teste anterior</h2><p>${plural(audit.diff.fixed.length, 'problema corrigido', 'problemas corrigidos')}, ${plural(audit.diff.fresh.length, 'novo', 'novos')} e ${plural(audit.diff.persisting.length, 'ainda aberto', 'ainda abertos')}.</p>${audit.diff.fixed.length ? `<ul>${audit.diff.fixed.map((f) => `<li>Corrigido: ${esc(f.title)}</li>`).join('')}</ul>` : ''}` : ''}
<h2>Problemas encontrados</h2>${issueHtml || '<p>Nenhum.</p>'}
${audit.colors ? `<h2>Cores e contraste</h2><p>${audit.colors.failing ? `${plural(audit.colors.failing, 'combinação de texto e fundo reprovada', 'combinações de texto e fundo reprovadas')} de ${audit.colors.pairs.length} medidas.` : `As ${audit.colors.pairs.length} combinações de texto e fundo medidas passam no mínimo de leitura (WCAG AA).`}</p>${audit.colors.failing ? `<table><thead><tr><th scope="col">Amostra</th><th scope="col">Texto e fundo</th><th scope="col">Contraste</th><th scope="col">Cor sugerida</th></tr></thead><tbody>${audit.colors.pairs.filter((p) => !p.ok).slice(0, 15).map((p) => `<tr><td><span style="background:${esc(p.bg)};color:${esc(p.fg)};border:1px solid #d2d2d7;border-radius:8px;padding:5px 12px;font-weight:600">Texto</span></td><td><code>${esc(p.fg)}</code> <code>${esc(p.bg)}</code></td><td class="bad">${p.ratio} de ${p.required}</td><td>${p.suggestion ? `<span style="background:${esc(p.bg)};color:${esc(p.suggestion.fg)};border:1px solid #d2d2d7;border-radius:8px;padding:5px 12px;font-weight:600">Texto</span> <code>${esc(p.suggestion.fg)}</code>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}
<h2>Segurança</h2><table><tbody>${audit.security.checks.map((c) => `<tr><th scope="row">${esc(c.name)}</th><td class="${c.ok ? 'good' : 'bad'}">${c.ok ? 'Ok' : 'Ajustar'}</td><td>${esc(c.detail)}</td></tr>`).join('')}</tbody></table>
<h2>Páginas testadas</h2><table><thead><tr><th scope="col">Página</th><th scope="col">Título</th><th scope="col">Problemas</th></tr></thead><tbody>${audit.pages.map((p) => `<tr><td><code>${esc(p.path)}</code></td><td>${esc(p.error ?? p.title)}</td><td>${p.issueCount}</td></tr>`).join('')}</tbody></table>
${shots.length ? `<h2>Página inicial em cada tela</h2><div class="shots">${shots.map((s) => { const w = s.width > 1000 ? 280 : s.width > 600 ? 170 : 105; return `<figure><img src="${s.src}" alt="${esc(s.name)}" style="width:${w}px;height:${Math.round((w * s.height) / s.width)}px"><figcaption>${esc(s.name)}<br>${s.width} × ${s.height}</figcaption></figure>`; }).join('')}</div>` : ''}
<footer>Verificações automáticas não substituem testes com pessoas, leitores de tela ou um teste de invasão. As notas variam com a rede e o servidor no momento do teste.</footer>
</main></body></html>`;
}

export async function buildPdf(audit) {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(await buildReport(audit), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  } finally {
    await browser.close().catch(() => {});
  }
}

export function buildCsv(audit) {
  // Células que começam com = + - @ seriam executadas como fórmula pelo Excel.
  const cell = (v) => `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
  const rows = [['Gravidade', 'Categoria', 'Problema', 'Descrição', 'Como resolver', 'Página', 'Seletor', 'Evidência']];
  for (const i of audit.issues) {
    const evidence = i.evidence.length ? i.evidence : [{}];
    for (const e of evidence) rows.push([SEVERITY_LABEL[i.severity], i.category, i.title, i.description, i.fix, e.page ?? i.pages.join(' '), e.selector, e.detail]);
  }
  return '\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

export const FORMATS = {
  html: { type: 'text/html; charset=utf-8', build: buildReport },
  pdf: { type: 'application/pdf', build: buildPdf },
  csv: { type: 'text/csv; charset=utf-8', build: buildCsv },
  json: { type: 'application/json; charset=utf-8', build: (a) => JSON.stringify(a, null, 2) },
  md: { type: 'text/markdown; charset=utf-8', build: (a) => (a.issues.length ? buildPrompt(a, a.issues) : 'Nenhum problema encontrado.') },
};
