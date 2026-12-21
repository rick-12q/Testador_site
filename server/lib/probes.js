/* Funções executadas DENTRO da página testada (page.evaluate). Não podem usar nada de fora do próprio corpo. */

/** Rola a página inteira para disparar imagens lazy e animações de entrada, e volta ao topo. */
export async function scrollThrough() {
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const step = Math.max(400, window.innerHeight * 0.8);
  const limit = Date.now() + 6000;
  for (let y = 0; y < document.documentElement.scrollHeight && Date.now() < limit; y += step) {
    window.scrollTo({ top: y, behavior: 'instant' });
    await pause(90);
  }
  const pending = [...document.images].filter((i) => !i.complete);
  await Promise.race([Promise.allSettled(pending.map((i) => i.decode())), pause(2500)]);
  window.scrollTo({ top: 0, behavior: 'instant' });
  await pause(250);
}

export function collectPage() {
  const selectorOf = (el) => {
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && parts.length < 5; node = node.parentElement) {
      if (node.id && /^[A-Za-z][\w-]*$/.test(node.id)) {
        parts.unshift('#' + node.id);
        break;
      }
      let part = node.tagName.toLowerCase();
      const cls = [...node.classList].filter((c) => /^[A-Za-z][\w-]*$/.test(c)).slice(0, 2);
      if (cls.length) part += '.' + cls.join('.');
      const twins = node.parentElement ? [...node.parentElement.children].filter((s) => s.tagName === node.tagName) : [];
      if (twins.length > 1) part += `:nth-of-type(${twins.indexOf(node) + 1})`;
      parts.unshift(part);
    }
    return parts.join(' > ');
  };
  const snippet = (el) => el.cloneNode(false).outerHTML.slice(0, 300);
  const evidence = (el, detail) => ({ selector: selectorOf(el), html: snippet(el), detail });
  const meta = (name) => document.querySelector(`meta[name="${name}" i],meta[property="${name}" i]`)?.getAttribute('content')?.trim() ?? null;

  const links = [];
  const deadAnchors = [];
  const noDestination = [];
  for (const a of document.querySelectorAll('a,area')) {
    const href = a.getAttribute('href');
    if (href === null) {
      // <a> sem href mas com id/name é uma âncora de destino legítima.
      if (!a.id && !a.getAttribute('name') && !a.getAttribute('role')) noDestination.push(evidence(a, 'Sem atributo href'));
      continue;
    }
    const trimmed = href.trim();
    if (trimmed === '' || trimmed === '#' || /^javascript:\s*(void|;|$)/i.test(trimmed)) {
      if (a.getAttribute('role') !== 'button') noDestination.push(evidence(a, `href="${trimmed}"`));
      continue;
    }
    if (/^#[^/!]/.test(trimmed)) {
      let id = trimmed.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // usa como está
      }
      if (id !== 'top' && !document.getElementById(id) && !document.getElementsByName(id).length) deadAnchors.push(evidence(a, `Nenhum elemento com id="${id}"`));
      continue;
    }
    if (/^https?:$/.test(a.protocol)) links.push({ href: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 80), selector: selectorOf(a) });
  }

  const images = [...document.images];
  const brokenImages = images.filter((i) => (i.currentSrc || i.getAttribute('src')) && i.complete && i.naturalWidth === 0).map((i) => evidence(i, i.currentSrc || i.src));

  const badJsonLd = [];
  let jsonLd = 0;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      JSON.parse(s.textContent);
      jsonLd++;
    } catch (error) {
      badJsonLd.push({ selector: selectorOf(s), html: s.textContent.trim().slice(0, 200), detail: error.message });
    }
  }

  const nav = performance.getEntriesByType('navigation')[0];
  const resources = performance.getEntriesByType('resource');
  const insecure = location.protocol === 'https:'
    ? [...document.querySelectorAll('img[src^="http:"],script[src^="http:"],link[rel="stylesheet"][href^="http:"],iframe[src^="http:"],video[src^="http:"],source[src^="http:"],form[action^="http:"]')].map((el) => evidence(el, el.src || el.href || el.action))
    : [];

  return {
    title: document.title.trim(),
    lang: document.documentElement.getAttribute('lang')?.trim() || null,
    description: meta('description'),
    robots: meta('robots'),
    viewport: meta('viewport'),
    generator: meta('generator'),
    ogTitle: meta('og:title'),
    ogImage: meta('og:image'),
    canonical: document.querySelector('link[rel="canonical" i]')?.href ?? null,
    favicon: Boolean(document.querySelector('link[rel~="icon" i]')),
    h1: [...document.querySelectorAll('h1')].map((h) => (h.innerText || h.textContent || '').trim().slice(0, 120)),
    words: (document.body?.innerText.match(/\S+/g) ?? []).length,
    links,
    deadAnchors: deadAnchors.slice(0, 20),
    noDestination: noDestination.slice(0, 20),
    imageCount: images.length,
    brokenImages: brokenImages.slice(0, 20),
    insecure: insecure.slice(0, 20),
    jsonLd,
    badJsonLd,
    timing: nav ? { ttfb: Math.round(nav.responseStart), domReady: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd) } : null,
    requests: resources.length + 1,
  };
}

/** Procura o que faz a página rolar para os lados nesta largura. */
export function findOverflow(width) {
  const root = document.documentElement;
  const body = document.body;
  const hidden = (el) => ['hidden', 'clip'].includes(getComputedStyle(el).overflowX);
  if (!body || hidden(root) || (hidden(body) && getComputedStyle(root).overflowX === 'visible')) return null;
  const extra = Math.max(root.scrollWidth, body.scrollWidth) - width;
  if (extra <= 1) return null;
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true;
    return false;
  };
  const found = [];
  for (const el of body.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.right + window.scrollX <= width + 1 || clipped(el)) continue;
    if (found.some((f) => f.el.contains(el) && f.right >= r.right - 1)) continue;
    found.push({ el, right: r.right });
    if (found.length >= 5) break;
  }
  return {
    extra: Math.round(extra),
    culprits: found.map(({ el, right }) => ({
      selector: (el.id ? '#' + el.id : el.tagName.toLowerCase() + [...el.classList].slice(0, 3).map((c) => '.' + c).join('')),
      html: el.cloneNode(false).outerHTML.slice(0, 300),
      detail: `Passa ${Math.round(right - width)}px da borda direita`,
    })),
  };
}

/** Texto visível abaixo de 12px no celular. */
export function findTinyText() {
  const found = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue.trim();
    const el = walker.currentNode.parentElement;
    if (text.length < 3 || !el || found.has(el)) continue;
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    if (size >= 12 || size === 0 || style.visibility === 'hidden' || !el.getClientRects().length) continue;
    found.set(el, { selector: el.tagName.toLowerCase() + [...el.classList].slice(0, 3).map((c) => '.' + c).join(''), html: el.cloneNode(false).outerHTML.slice(0, 200), detail: `${size.toFixed(1)}px em "${text.slice(0, 40)}"` });
    if (found.size >= 40) break;
  }
  return [...found.values()];
}
