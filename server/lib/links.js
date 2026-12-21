import { cleanUrl, isUnsafe, pageKey, sameSite } from './urls.js';

/** Muitos sites (Instagram, LinkedIn, bancos) recusam robôs: isso não significa link quebrado. */
const INCONCLUSIVE = new Set([401, 403, 405, 406, 407, 408, 425, 429, 451, 503, 999]);

export async function checkLinks(request, home, linksByPage, knownStatus, { signal, limit = 400, onProgress = () => {} } = {}) {
  const targets = new Map();
  for (const [page, links] of linksByPage) {
    for (const link of links) {
      const url = cleanUrl(link.href);
      if (!url || isUnsafe(url)) continue;
      const key = pageKey(url);
      if (!targets.has(key)) targets.set(key, { url, key, internal: sameSite(url, home), from: [] });
      const t = targets.get(key);
      if (!t.from.some((f) => f.page === page)) t.from.push({ page, selector: link.selector, text: link.text });
    }
  }
  // Internos primeiro: se o limite cortar algo, que sejam links externos.
  const all = [...targets.values()].sort((a, b) => Number(b.internal) - Number(a.internal));
  const queue = all.slice(0, limit);
  const total = queue.length;
  let broken = [];
  let externalOk = 0;
  let inconclusive = 0;
  let done = 0;

  async function statusOf(url) {
    const options = { timeout: 12000, failOnStatusCode: false, maxRedirects: 10 };
    try {
      const head = await request.head(url, options);
      if (head.status() < 400) return head.status();
      if (/\.(mp4|webm|mov|zip|rar|7z|dmg|exe)$/i.test(new URL(url).pathname)) return head.status();
      return (await request.get(url, options)).status(); // Vários servidores recusam HEAD, mas aceitam GET.
    } catch (error) {
      return /ENOTFOUND|EAI_NONAME|ECONNREFUSED|ERR_NAME/i.test(error.message) ? 0 : -1;
    }
  }

  async function worker() {
    while (queue.length) {
      signal?.throwIfAborted();
      const t = queue.shift();
      const status = knownStatus.get(t.key) ?? (await statusOf(t.url));
      if (status === -1 || INCONCLUSIVE.has(status)) inconclusive++;
      else if (status === 0 || status >= 400) broken.push({ ...t, status });
      else if (!t.internal) externalOk++;
      onProgress(++done, total);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  // Nenhum site externo respondeu: o problema é a rede deste computador, não os links.
  const silent = broken.filter((b) => !b.internal && b.status === 0);
  if (silent.length > 1 && !externalOk && !broken.some((b) => !b.internal && b.status)) {
    broken = broken.filter((b) => !silent.includes(b));
    inconclusive += silent.length;
  }
  return { found: all.length, checked: done, inconclusive, broken };
}
