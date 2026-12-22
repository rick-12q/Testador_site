import { displayPath } from './urls.js';

export const SEVERITIES = ['critical', 'serious', 'moderate', 'minor'];
export const SEVERITY_LABEL = { critical: 'Crítico', serious: 'Grave', moderate: 'Moderado', minor: 'Leve' };
const MAX_EVIDENCE = 40;

/** Junta a mesma falha encontrada em várias páginas em um único problema. */
export class IssueList {
  constructor() {
    this.map = new Map();
  }

  /** `page` nulo = problema do site todo. `source` diz qual verificação precisa rodar de novo para dar o problema como resolvido. */
  add({ id, category, severity, title, description, fix = '', helpUrl = null, page = null, evidence = [], source = 'page' }) {
    let issue = this.map.get(id);
    if (!issue) {
      issue = { id, category, severity, title, description, fix, helpUrl, source, pages: [], count: 0, evidence: [] };
      this.map.set(id, issue);
    }
    if (SEVERITIES.indexOf(severity) < SEVERITIES.indexOf(issue.severity)) issue.severity = severity;
    if (page && !issue.pages.includes(page)) issue.pages.push(page);
    issue.count += Math.max(1, evidence.length);
    // Limite por página, para as primeiras não ocuparem todo o espaço de exemplos.
    for (const e of evidence.slice(0, 6)) {
      if (issue.evidence.length >= MAX_EVIDENCE) break;
      issue.evidence.push({ page, selector: '', html: '', detail: '', ...e });
    }
  }

  toArray() {
    return [...this.map.values()].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || b.pages.length - a.pages.length || b.count - a.count);
  }
}

export const countBySeverity = (issues) => Object.fromEntries(SEVERITIES.map((s) => [s, issues.filter((i) => i.severity === s).length]));

// Regras que o axe ainda não traduziu para o português.
const AXE_PT = {
  'aria-braille-equivalent': ['Atributos ARIA para braille precisam de equivalente em texto', 'Garanta um nome comum além de aria-braillelabel e aria-brailleroledescription.'],
  'aria-conditional-attr': ['Atributo ARIA usado fora da regra do elemento', 'Alguns atributos ARIA só valem em certas condições para cada função (role).'],
  'aria-deprecated-role': ['Função ARIA obsoleta', 'O valor de role usado foi retirado do padrão e pode ser ignorado por leitores de tela.'],
  'aria-prohibited-attr': ['Atributo ARIA proibido neste elemento', 'O leitor de tela pode ignorar o atributo ou anunciar algo errado.'],
  'aria-tab-name': ['Aba sem nome acessível', 'Quem usa leitor de tela não sabe o que a aba abre.'],
  'summary-name': ['Elemento summary sem texto', 'Quem usa leitor de tela não sabe o que a seção expansível contém.'],
  'target-size': ['Área de toque pequena demais', 'Botões e links precisam de pelo menos 24 × 24 px, ou de espaço livre em volta, para não haver toque errado.'],
};

export function addAxeIssues(list, page, violations) {
  for (const v of violations) {
    list.add({
      id: 'axe-' + v.id,
      category: 'Acessibilidade',
      severity: SEVERITIES.includes(v.impact) ? v.impact : 'moderate',
      title: AXE_PT[v.id]?.[0] ?? v.help,
      description: AXE_PT[v.id]?.[1] ?? v.description,
      helpUrl: v.helpUrl,
      page,
      evidence: v.nodes.map((n) => ({
        selector: n.target.flat().join(' '),
        html: n.html.slice(0, 300),
        detail: (n.failureSummary ?? '').replace(/:?\s*\$\{[^}]*\}/g, '').replace(/\s*\n\s*/g, ' ').slice(0, 400),
      })),
    });
  }
}

export function addPageIssues(list, page, d, extra) {
  const add = (issue) => list.add({ page, ...issue });
  const seo = (id, severity, title, description, fix, evidence = []) => add({ id, category: 'SEO', severity, title, description, fix, evidence });

  if (!d.title) seo('title-missing', 'serious', 'Página sem título', 'O <title> é o que aparece no Google, na aba e ao compartilhar.', 'Adicione um <title> único que descreva esta página, com até 60 caracteres.');
  else if (d.title.length > 70) seo('title-long', 'minor', 'Título longo demais', 'O Google corta títulos acima de cerca de 60 caracteres.', 'Encurte o <title> mantendo o assunto principal no começo.', [{ detail: `${d.title.length} caracteres: "${d.title}"` }]);
  if (!d.description) seo('description-missing', 'moderate', 'Página sem descrição para o Google', 'Sem meta description, o buscador escolhe sozinho o texto exibido no resultado.', 'Adicione <meta name="description"> com um resumo próprio desta página, entre 70 e 160 caracteres.');
  else if (d.description.length > 200) seo('description-long', 'minor', 'Descrição longa demais', 'O buscador corta descrições acima de cerca de 160 caracteres.', 'Encurte a meta description.', [{ detail: `${d.description.length} caracteres` }]);
  if (d.h1.length === 0) seo('h1-missing', 'moderate', 'Página sem título principal (h1)', 'O h1 diz a buscadores e leitores de tela qual é o assunto da página.', 'Transforme o título principal já existente em <h1>, sem mudar a aparência.');
  else if (d.h1.length > 1) seo('h1-multiple', 'minor', 'Mais de um h1 na página', 'Vários títulos principais diluem o assunto da página.', 'Mantenha um <h1> e rebaixe os demais para <h2>, preservando o estilo visual.', d.h1.map((h) => ({ detail: `h1: "${h}"` })));
  if (/noindex/i.test(d.robots ?? '')) seo('noindex', 'serious', 'Página bloqueada para o Google', 'A meta robots contém noindex: esta página não aparece em buscas.', 'Se a página deve ser encontrada, remova o noindex. Se for proposital, ignore este item.', [{ detail: `<meta name="robots" content="${d.robots}">` }]);
  if (!d.ogTitle || !d.ogImage) seo('og-missing', 'minor', 'Prévia de compartilhamento incompleta', 'Sem og:title e og:image, o link enviado no WhatsApp ou nas redes fica sem imagem ou título.', 'Adicione og:title, og:description e og:image (1200×630, URL absoluta).', [{ detail: 'Faltando: ' + [!d.ogTitle && 'og:title', !d.ogImage && 'og:image'].filter(Boolean).join(', ') }]);
  if (d.badJsonLd.length) seo('jsonld-invalid', 'moderate', 'Dados estruturados com erro', 'O JSON-LD não pode ser lido, então o Google o descarta.', 'Corrija a sintaxe do JSON.', d.badJsonLd);
  if (!d.favicon && page === extra.homeUrl) seo('favicon-missing', 'minor', 'Site sem ícone declarado', 'O ícone aparece na aba do navegador e no resultado do Google.', 'Adicione <link rel="icon"> no <head>.');

  if (!d.viewport) add({ id: 'viewport-missing', category: 'Responsividade', severity: 'critical', title: 'Página não preparada para celular', description: 'Sem a meta viewport, o celular mostra a versão de computador encolhida.', fix: 'Adicione <meta name="viewport" content="width=device-width, initial-scale=1"> no <head>.' });

  if (d.brokenImages.length) add({ id: 'image-broken', category: 'Estabilidade', severity: 'serious', title: 'Imagem não carrega', description: 'O arquivo não existe, está com o caminho errado ou não é uma imagem válida.', fix: 'Corrija o caminho do arquivo (atenção a maiúsculas e minúsculas) ou publique a imagem que falta.', evidence: d.brokenImages });
  if (d.deadAnchors.length) add({ id: 'anchor-dead', category: 'Links', severity: 'moderate', title: 'Link para uma seção que não existe', description: 'O clique não leva a lugar nenhum: a página não tem o id indicado.', fix: 'Corrija o id da seção ou o href do link. Se o clique é tratado por JavaScript e funciona, pode ignorar.', evidence: d.deadAnchors });
  if (d.noDestination.length) add({ id: 'link-no-destination', category: 'Links', severity: 'minor', title: 'Link sem destino', description: 'O elemento parece um link, mas não tem endereço.', fix: 'Coloque o endereço real. Se ele executa uma ação na página, troque por <button>, mantendo o visual.', evidence: d.noDestination });
  if (d.insecure.length) add({ id: 'mixed-content', category: 'Segurança', severity: 'serious', title: 'Conteúdo sem HTTPS em página segura', description: 'O navegador bloqueia ou avisa sobre recursos carregados por http://.', fix: 'Troque os endereços http:// por https://.', evidence: d.insecure });

  if (extra.pageErrors.length) add({ id: 'js-error', category: 'Estabilidade', severity: 'serious', title: 'Erro de JavaScript na página', description: 'Um script parou no meio da execução. Parte da página pode não funcionar.', fix: 'Localize a origem pelo texto do erro e corrija a causa, sem apenas esconder a exceção.', evidence: extra.pageErrors.map((detail) => ({ detail })) });
  if (extra.consoleErrors.length) add({ id: 'console-error', category: 'Estabilidade', severity: 'moderate', title: 'Erro registrado no console', description: 'O navegador registrou falhas ao abrir a página.', fix: 'Corrija a causa de cada mensagem.', evidence: extra.consoleErrors.map((detail) => ({ detail })) });
  if (extra.failedRequests.length) add({ id: 'asset-failed', category: 'Estabilidade', severity: 'serious', title: 'Arquivo do site não encontrado', description: 'A página pede arquivos que o servidor não entrega.', fix: 'Publique o arquivo, corrija o caminho ou remova a referência.', evidence: extra.failedRequests.map((r) => ({ detail: `${r.status} em ${r.url}` })) });
  if (extra.heavy.length) add({ id: 'image-heavy', category: 'Desempenho', severity: 'moderate', title: 'Imagem pesada', description: 'Imagens acima de 500 KB atrasam a abertura, principalmente no 4G.', fix: 'Exporte em WebP ou AVIF no tamanho em que a imagem é exibida, sem perda visível.', evidence: extra.heavy.map((r) => ({ detail: `${(r.bytes / 1048576).toFixed(1)} MB em ${r.url}` })) });
  if (extra.tinyText.length) add({ id: 'text-tiny', category: 'Responsividade', severity: 'minor', title: 'Texto pequeno demais no celular', description: 'Textos abaixo de 12px são difíceis de ler na tela do celular.', fix: 'Aumente para pelo menos 12px no celular, sem mexer na versão de computador.', evidence: extra.tinyText });
  if (extra.faintFields.length) add({ id: 'field-contrast', category: 'Acessibilidade', severity: 'moderate', title: 'Campo de formulário quase invisível', description: 'A borda e o fundo do campo se confundem com a página. A WCAG pede contraste de 3:1 para o limite dos campos.', fix: 'Escureça a borda do campo, ou diferencie o fundo dele, até chegar a 3:1.', evidence: extra.faintFields });
  for (const o of extra.overflow) {
    add({ id: 'overflow', category: 'Responsividade', severity: o.kind === 'desktop' ? 'moderate' : 'serious', title: 'Página rola para os lados', description: 'O conteúdo é mais largo que a tela e corta ou desloca o layout.', fix: 'Corrija a largura do elemento indicado (max-width: 100%, min-width: 0, quebra de linha ou grid). Não use overflow-x: hidden no body para esconder o sintoma.', evidence: o.culprits.length ? o.culprits.map((c) => ({ ...c, detail: `${o.device} (${o.width}px): ${c.detail}` })) : [{ detail: `${o.device} (${o.width}px): sobra de ${o.extra}px` }] });
  }
}

/** Problemas que só aparecem comparando páginas entre si. */
export function addSiteIssues(list, pages, files, links, crawl) {
  const ok = pages.filter((p) => p.ok);
  const repeated = (field) => {
    const groups = new Map();
    for (const p of ok) if (p[field]) groups.set(p[field], [...(groups.get(p[field]) ?? []), p]);
    return [...groups.values()].filter((g) => g.length > 1);
  };
  for (const [field, id, title, severity] of [['title', 'title-duplicate', 'Páginas diferentes com o mesmo título', 'moderate'], ['description', 'description-duplicate', 'Páginas diferentes com a mesma descrição', 'minor']]) {
    for (const group of repeated(field)) for (const p of group) {
      list.add({ id, category: 'SEO', severity, title, description: 'O Google não consegue diferenciar as páginas no resultado da busca.', fix: 'Escreva um texto próprio para cada página, de acordo com o conteúdo dela.', page: p.url, evidence: [{ detail: `"${p[field]}" aparece em ${group.map((g) => displayPath(g.url)).slice(0, 6).join(', ')}` }], source: 'cross' });
    }
  }
  if (!files.hasRobots) list.add({ id: 'robots-missing', category: 'SEO', severity: 'minor', title: 'Site sem robots.txt', description: 'O arquivo orienta os buscadores e indica onde está o sitemap.', fix: 'Crie /robots.txt liberando o site e apontando para o sitemap.', source: 'site' });
  if (!files.sitemapFiles.length && ok.length > 1) list.add({ id: 'sitemap-missing', category: 'SEO', severity: 'moderate', title: 'Site sem sitemap.xml', description: 'Sem o sitemap, páginas novas ou pouco ligadas demoram a ser encontradas.', fix: 'Gere /sitemap.xml com todas as páginas públicas e cite-o no robots.txt.', source: 'site' });
  const blocked = pages.filter((p) => p.blockedByRobots);
  if (blocked.length) for (const p of blocked) list.add({ id: 'robots-blocked', category: 'SEO', severity: 'serious', title: 'Página bloqueada no robots.txt', description: 'Os buscadores são instruídos a não ler esta página.', fix: 'Se ela deve aparecer no Google, ajuste a regra Disallow. Se for proposital, ignore.', page: p.url, source: 'page' });
  if (crawl.sitemapCount && !files.rebased) {
    const orphans = ok.filter((p) => p.sources.length === 1 && p.sources[0] === 'sitemap');
    if (crawl.complete) for (const p of orphans) list.add({ id: 'orphan', category: 'Links', severity: 'minor', title: 'Página sem nenhum link apontando para ela', description: 'Está no sitemap, mas o visitante não chega nela navegando.', fix: 'Inclua um link em uma página relacionada, ou tire-a do sitemap se não for mais usada.', page: p.url, source: 'cross' });
  }
  for (const b of links.broken) {
    for (const from of b.from.slice(0, 10)) {
      list.add({ id: b.internal ? 'link-broken' : 'link-external-broken', category: 'Links', severity: b.internal ? 'serious' : 'moderate', title: b.internal ? 'Link interno quebrado' : 'Link externo quebrado', description: b.internal ? 'O link leva a uma página do próprio site que não existe.' : 'O link leva a um endereço fora do ar ou que não existe mais.', fix: b.internal ? 'Corrija o endereço do link ou crie a página. Se ela mudou de lugar, redirecione o endereço antigo.' : 'Atualize ou remova o link.', page: from.page, evidence: [{ selector: from.selector, detail: `${b.status || 'Sem resposta'} em ${b.url}${from.text ? ` (texto: "${from.text}")` : ''}` }], source: 'links' });
    }
  }
}
