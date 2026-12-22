import { gunzipSync } from 'node:zlib';
import { cleanUrl, displayPath, isFile, inScope, isUnsafe, pageKey, sameSite, templateOf } from './urls.js';

const decode = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&(apos|#0?39);/g, "'").trim();

export function parseSitemap(xml) {
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  if (!isIndex && !/<urlset[\s>]/i.test(xml)) return null; // SPAs devolvem o HTML da home com status 200 aqui.
  const tag = isIndex ? 'sitemap' : 'url';
  const locs = [...xml.matchAll(new RegExp(`<${tag}[\\s>][\\s\\S]*?<loc>([\\s\\S]*?)</loc>`, 'gi'))].map((m) => decode(m[1]));
  return { isIndex, locs };
}

export function parseRobots(text) {
  const sitemaps = [];
  const rules = [];
  let applies = false;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const match = line.match(/^([\w-]+)\s*:\s*(.*)$/);
    if (!match) continue;
    const [key, value] = [match[1].toLowerCase(), match[2].trim()];
    if (key === 'sitemap') sitemaps.push(value);
    else if (key === 'user-agent') {
      applies = value === '*' || (lastWasAgent && applies);
      lastWasAgent = true;
      continue;
    } else if (applies && value && (key === 'disallow' || key === 'allow')) rules.push({ allow: key === 'allow', path: value });
    lastWasAgent = false;
  }
  return { sitemaps, rules };
}

export function blockedByRobots(rules, href) {
  const u = new URL(href);
  const target = u.pathname + u.search;
  let best = null;
  for (const rule of rules) {
    const pattern = new RegExp('^' + rule.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (pattern.test(target) && (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow))) best = rule;
  }
  return best ? !best.allow : false;
}

/** Lê robots.txt e todos os sitemaps (inclusive índices e .gz). `request` é o APIRequestContext do Playwright. */
export async function readSiteFiles(request, home, scope = '/') {
  const origin = new URL(home).origin;
  const get = async (url) => {
    try {
      const res = await request.get(url, { timeout: 15000, failOnStatusCode: false });
      if (!res.ok()) return null;
      let body = await res.body();
      if (body[0] === 0x1f && body[1] === 0x8b) body = gunzipSync(body, { maxOutputLength: 60e6 });
      return body.toString('utf8');
    } catch {
      return null;
    }
  };

  const robotsText = await get(origin + '/robots.txt');
  const hasRobots = robotsText !== null && !/<html[\s>]/i.test(robotsText);
  const robots = hasRobots ? parseRobots(robotsText) : { sitemaps: [], rules: [] };

  const bases = [...new Set([origin + scope, origin + '/'])];
  const queue = [...bases.flatMap((b) => ['sitemap.xml', 'sitemap_index.xml', 'sitemap-index.xml'].map((f) => b + f)), ...robots.sitemaps.map((s) => cleanUrl(s, origin)).filter(Boolean), `${origin}/wp-sitemap.xml`];
  const seen = new Set();
  const files = [];
  const locs = [];
  while (queue.length && seen.size < 40 && locs.length < 20000) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const text = await get(url);
    const parsed = text && parseSitemap(text);
    if (!parsed) continue;
    const inside = inScope(url, scope);
    if (inside) files.push(url);
    if (parsed.isIndex) queue.unshift(...parsed.locs.map((l) => cleanUrl(l, origin)).filter(Boolean));
    else locs.push(...parsed.locs.map((loc) => ({ loc, base: inside ? origin + scope : origin + '/' })));
  }

  // Em localhost/homologação o sitemap costuma apontar para o domínio final: aproveita os caminhos no endereço testado.
  const own = locs.filter((l) => sameSite(l.loc, home) && inScope(l.loc, scope));
  const foreign = locs.filter((l) => !sameSite(l.loc, home));
  const rebased = own.length === 0 && foreign.length > 0;
  const urls = (rebased ? foreign.map(({ loc, base }) => { try { const u = new URL(loc); const path = u.pathname.startsWith(scope) ? u.pathname.slice(scope.length) : u.pathname.slice(1); return base + path + u.search; } catch { return null; } }) : own.map((l) => l.loc))
    .map((l) => l && cleanUrl(l, origin))
    .filter((l) => l && inScope(l, scope));
  return { hasRobots, robotsRules: robots.rules, sitemapFiles: files, sitemapUrls: urls, rebased };
}

/**
 * Fila de páginas a visitar. Quando há mais páginas do que o limite, dá preferência a modelos
 * ainda não vistos: 500 produtos iguais não consomem a vez de /contato.
 */
export class Frontier {
  constructor(home, { exclude = [], scope = '/' } = {}) {
    this.home = home;
    this.scope = scope;
    this.exclude = exclude.map((s) => s.toLowerCase()).filter(Boolean);
    this.known = new Map();
    this.waiting = new Map();
    this.groupCount = new Map();
    this.variants = new Map();
    this.skipped = new Map();
  }

  add(href, { depth = 0, source = 'link', base } = {}) {
    const url = cleanUrl(href, base ?? this.home);
    if (!url || !sameSite(url, this.home) || isFile(url)) return false;
    const key = pageKey(url);
    const existing = this.known.get(key);
    if (existing) {
      existing.sources.add(source);
      if (depth < existing.depth) existing.depth = depth;
      return false;
    }
    if (!inScope(url, this.scope)) return this.skip(url, `Fora de ${this.scope}, a pasta deste site`);
    const path = displayPath(url);
    if (isUnsafe(url)) return this.skip(url, 'Link que altera a sessão (sair, excluir, carrinho)');
    if (this.exclude.some((x) => path.toLowerCase().includes(x))) return this.skip(url, 'Excluída nas opções do teste');
    const u = new URL(url);
    if (u.search) {
      const count = (this.variants.get(u.pathname) ?? 0) + 1;
      this.variants.set(u.pathname, count);
      if (count > 8) return this.skip(url, 'Variação repetida do mesmo endereço (filtros ou calendário)');
    }
    const entry = { url, key, depth, order: this.known.size, sources: new Set([source]), group: templateOf(url) };
    this.known.set(key, entry);
    this.waiting.set(key, entry);
    return true;
  }

  skip(url, reason) {
    if (this.skipped.size < 500) this.skipped.set(pageKey(url), { url, reason });
    return false;
  }

  next() {
    let best = null;
    let bestRank = null;
    for (const entry of this.waiting.values()) {
      const rank = [this.groupCount.get(entry.group) ?? 0, entry.depth, entry.order];
      if (!best || rank[0] < bestRank[0] || (rank[0] === bestRank[0] && (rank[1] < bestRank[1] || (rank[1] === bestRank[1] && rank[2] < bestRank[2])))) {
        best = entry;
        bestRank = rank;
      }
    }
    if (!best) return null;
    this.waiting.delete(best.key);
    this.groupCount.set(best.group, (this.groupCount.get(best.group) ?? 0) + 1);
    return best;
  }

  /** Marca como já visitado o destino de um redirecionamento. Devolve false se a página já era conhecida e saiu da fila. */
  claim(url, entry) {
    const key = pageKey(url);
    if (key === entry.key) return true;
    const existing = this.known.get(key);
    if (existing && !this.waiting.has(key)) return false;
    this.waiting.delete(key);
    this.known.set(key, existing ?? { ...entry, url, key });
    return true;
  }
}
