import { AppError } from './errors.js';

const TRACKING = /^(utm_\w+|fbclid|gclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|_ga|_gl|igshid|ref_src)$/i;
const FILE_EXT = /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z|gz|tgz|dmg|exe|apk|msi|jpe?g|png|gif|webp|avif|svg|ico|bmp|mp4|webm|mov|mp3|wav|ogg|woff2?|ttf|otf|eot|css|m?js|json|xml|txt|csv|ics|vcf|map)$/i;
// Links GET que mudam estado: visitar "sair" ou "adicionar ao carrinho" altera a sessão do site testado.
const UNSAFE = /(^|\/)(logout|log-out|signout|sign-out|sair|deslogar|delete|excluir|remover|unsubscribe)(\/|$|\.|\?)|[?&](add-to-cart|remove_item|action=(logout|delete))/i;

const isLocalHost = (host) => /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\]|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|.+\.(local|localhost|test))$/i.test(host);
export const isLocalUrl = (url) => isLocalHost(new URL(url).hostname);

/** Aceita "meusite.com", "localhost:5173" ou a URL completa e devolve uma URL http(s) válida. */
export function normalizeInput(raw) {
  let text = String(raw ?? '').trim();
  if (!text) throw new AppError('Informe o endereço do site.');
  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text);
  if (!hasScheme) {
    if (/^(javascript|data|mailto|tel|file|about|blob|vbscript):/i.test(text)) throw new AppError('Só é possível testar endereços http:// ou https://.');
    const host = text.split(/[/?#]/)[0].replace(/:\d+$/, '');
    text = (isLocalHost(host) ? 'http://' : 'https://') + text;
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new AppError(`"${raw}" não é um endereço válido. Exemplo: https://meusite.com.br`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new AppError('Só é possível testar endereços http:// ou https://.');
  if (!isLocalHost(url.hostname) && !url.hostname.includes('.')) throw new AppError(`"${raw}" não é um endereço válido. Exemplo: https://meusite.com.br`);
  if (url.username || url.password) throw new AppError('Remova o usuário e a senha do endereço: eles ficariam gravados no relatório.');
  return url.href;
}

const bareHost = (u) => u.hostname.replace(/^www\./, '').toLowerCase() + (u.port ? ':' + u.port : '');

export function sameSite(a, b) {
  try {
    return bareHost(new URL(a)) === bareHost(new URL(b));
  } catch {
    return false;
  }
}

/** Limpa a URL para visita: resolve relativos, remove âncora e parâmetros de rastreamento. */
export function cleanUrl(href, base) {
  let u;
  try {
    u = new URL(href, base);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  // "#/rota" e "#!/rota" são páginas de verdade em SPAs com hash router; "#secao" não é.
  if (!/^#!?\//.test(u.hash)) u.hash = '';
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  u.searchParams.sort();
  return u.href;
}

/** Chave para saber se duas URLs são a mesma página (www, protocolo, barra final, index.html). */
export function pageKey(href) {
  const u = new URL(href);
  let path = u.pathname.replace(/\/(index|default)\.(html?|php|aspx?)$/i, '/').replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/$/, '');
  try {
    path = decodeURI(path);
  } catch {
    // Percent-encoding inválido: usa o caminho como veio.
  }
  const hash = u.hash.replace(/\/$/, '') === '#' ? '' : u.hash.replace(/\/$/, '');
  return bareHost(u) + path + u.search + hash;
}

export const isFile = (href) => FILE_EXT.test(new URL(href).pathname);
export const isUnsafe = (href) => {
  const u = new URL(href);
  return UNSAFE.test(u.pathname + u.search);
};

/** Agrupa páginas do mesmo modelo: /blog/a e /blog/b caem em "/blog/*". */
export function templateOf(href) {
  const u = new URL(href);
  const parts = (u.pathname + (u.hash.startsWith('#') ? u.hash.replace(/^#!?/, '') : '')).split('/').filter(Boolean);
  if (parts.length <= 1) return '/' + (parts[0] ?? '') + (u.search ? '?' : '');
  return '/' + parts[0] + '/*'.repeat(parts.length - 1);
}

/**
 * Pasta em que o site vive. Vários sites dividem o mesmo domínio (GitHub Pages, /pt/, /loja/):
 * "a.github.io/Site/index.html" fica restrito a "/Site/"; "a.com/sobre" vale para o domínio todo.
 * A mesma regra existe em src/lib.ts, para a interface avisar antes do teste.
 */
export function scopeOf(href) {
  const u = new URL(href);
  const first = u.pathname.split('/')[1];
  if (/\.(github|gitlab)\.io$/i.test(u.hostname) && first && !first.includes('.')) return `/${first}/`;
  return u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
}
export function inScope(href, scope) {
  const path = new URL(href).pathname;
  return path.startsWith(scope) || path + '/' === scope;
}

export function displayPath(href) {
  const u = new URL(href);
  let p = u.pathname + u.search + u.hash;
  try {
    p = decodeURI(p);
  } catch {
    // mantém codificado
  }
  return p || '/';
}
