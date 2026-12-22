import tls from 'node:tls';
import { isLocalUrl } from './urls.js';

function certificate(host, port) {
  return new Promise((resolve) => {
    const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: false, timeout: 10000 }, () => {
      const cert = socket.getPeerCertificate();
      resolve({ valid: socket.authorized, reason: socket.authorizationError ? String(socket.authorizationError) : null, expires: cert?.valid_to ? new Date(cert.valid_to) : null, issuer: cert?.issuer?.O ?? null });
      socket.destroy();
    });
    socket.on('error', () => resolve(null));
    socket.on('timeout', () => { socket.destroy(); resolve(null); });
  });
}

const HEADER_FIX = 'Configure o cabeçalho na hospedagem (vercel.json, _headers da Netlify/Cloudflare, .htaccess ou nginx). GitHub Pages não permite cabeçalhos próprios: nesse caso, só com um proxy como o Cloudflare na frente.';

/** Verificações passivas: lê respostas públicas do site, sem tentar explorar nada. */
export async function checkSecurity(request, home, scope = '/') {
  const checks = [];
  const add = (id, name, ok, detail, severity = 'moderate', fix = '') => checks.push({ id, name, ok, detail, severity, fix });
  const url = new URL(home);
  const local = isLocalUrl(home);
  const https = url.protocol === 'https:';

  let res;
  try {
    res = await request.get(home, { timeout: 20000, failOnStatusCode: false });
  } catch (error) {
    return { checks, error: error.message.split('\n')[0], framable: false, local };
  }
  const h = res.headers();
  const csp = h['content-security-policy'] ?? '';
  const frameAncestors = /frame-ancestors/i.test(csp);

  if (!local) {
    add('https', 'HTTPS', https, https ? 'O site abre com conexão criptografada.' : 'O site abre sem criptografia.', 'critical', 'Ative um certificado TLS na hospedagem e sirva o site só por HTTPS.');
    if (https) {
      const cert = await certificate(url.hostname, Number(url.port) || 443);
      if (cert) {
        const days = cert.expires ? Math.floor((cert.expires - Date.now()) / 864e5) : null;
        if (!cert.valid) add('certificate', 'Certificado', false, `Certificado recusado: ${cert.reason}.`, 'critical', 'Reemita o certificado para este domínio com a cadeia completa.');
        else if (days !== null) add('certificate', 'Certificado', days > 14, days > 14 ? `Válido por mais ${days} dias.` : `Vence em ${days} dias.`, 'serious', 'Renove o certificado e confira se a renovação automática está ativa.');
      }
      if (!url.port) {
        try {
          const plain = await request.get(`http://${url.host}/`, { maxRedirects: 0, timeout: 10000, failOnStatusCode: false });
          const ok = plain.status() >= 300 && plain.status() < 400 && /^https:/i.test(plain.headers().location ?? '');
          add('http-redirect', 'Redirecionamento para HTTPS', ok, ok ? 'http:// leva para https://.' : `http:// respondeu ${plain.status()} sem levar para https://.`, 'serious', 'Crie um redirecionamento 301 de http:// para https:// na hospedagem.');
        } catch {
          // Porta 80 fechada: não há versão insegura para redirecionar.
        }
      }
      add('hsts', 'Strict-Transport-Security', Boolean(h['strict-transport-security']), h['strict-transport-security'] ? 'O navegador é obrigado a usar HTTPS.' : 'O navegador não é obrigado a usar HTTPS nas próximas visitas.', 'moderate', `Envie "Strict-Transport-Security: max-age=31536000". ${HEADER_FIX}`);
    }
  }
  add('csp', 'Content-Security-Policy', Boolean(csp), csp ? 'Há uma política limitando de onde vêm scripts e conteúdo.' : 'Nada limita de onde podem vir scripts e conteúdo.', 'moderate', `Monte a política a partir das origens que o site já usa e publique primeiro como Content-Security-Policy-Report-Only para não quebrar nada. ${HEADER_FIX}`);
  const nosniff = h['x-content-type-options']?.toLowerCase() === 'nosniff';
  add('nosniff', 'X-Content-Type-Options', nosniff, nosniff ? 'O navegador respeita o tipo declarado dos arquivos.' : 'O navegador pode interpretar arquivos com o tipo errado.', 'minor', `Envie "X-Content-Type-Options: nosniff". ${HEADER_FIX}`);
  const xfo = Boolean(h['x-frame-options']) || frameAncestors;
  add('frame', 'Proteção contra clickjacking', xfo, xfo ? 'Outros sites não podem embutir estas páginas livremente.' : 'Qualquer site pode exibir estas páginas dentro de um iframe.', 'moderate', `Envie "Content-Security-Policy: frame-ancestors 'self'" ou "X-Frame-Options: SAMEORIGIN". ${HEADER_FIX}`);
  add('referrer', 'Referrer-Policy', Boolean(h['referrer-policy']), h['referrer-policy'] ? 'Definida pelo site.' : 'Não definida; vale o padrão do navegador.', 'minor', `Envie "Referrer-Policy: strict-origin-when-cross-origin". ${HEADER_FIX}`);
  add('permissions', 'Permissions-Policy', Boolean(h['permissions-policy']), h['permissions-policy'] ? 'O acesso a câmera, microfone e localização está delimitado.' : 'O acesso a câmera, microfone e localização não está delimitado.', 'minor', `Desative o que o site não usa, por exemplo "Permissions-Policy: camera=(), microphone=(), geolocation=()". ${HEADER_FIX}`);

  const leaks = ['server', 'x-powered-by', 'x-aspnet-version'].filter((k) => /\d+\.\d+/.test(h[k] ?? '')).map((k) => `${k}: ${h[k]}`);
  add('version-leak', 'Versão do servidor oculta', leaks.length === 0, leaks.length ? `A resposta revela ${leaks.join(', ')}.` : 'A resposta não revela versões de software.', 'minor', 'Remova o número da versão desses cabeçalhos na configuração do servidor.');

  const cookies = res.headersArray().filter((x) => x.name.toLowerCase() === 'set-cookie').map((x) => x.value);
  if (cookies.length) {
    const weak = cookies.filter((c) => (https && !/;\s*secure/i.test(c)) || !/;\s*samesite/i.test(c) || (/sess|auth|token|sid/i.test(c.split('=')[0]) && !/;\s*httponly/i.test(c))).map((c) => c.split('=')[0]);
    add('cookies', 'Cookies protegidos', weak.length === 0, weak.length ? `Sem Secure, HttpOnly ou SameSite: ${weak.join(', ')}.` : `${cookies.length} cookie(s) com os atributos de proteção.`, 'moderate', 'Defina Secure e SameSite em todos os cookies, e HttpOnly nos de sessão.');
  }

  // Só acusa quando o conteúdo é mesmo do arquivo: SPAs respondem 200 com a home para qualquer caminho.
  const exposed = [];
  const roots = [...new Set([url.origin + '/', url.origin + scope])];
  for (const root of roots) for (const [file, looksReal] of [['.env', /^\s*(#.*\n\s*)*[A-Z][A-Z0-9_]*\s*=/], ['.git/HEAD', /^(ref: refs\/|[0-9a-f]{40}\s*$)/]]) {
    try {
      const r = await request.get(root + file, { timeout: 8000, failOnStatusCode: false, maxRedirects: 0 });
      if (r.status() === 200 && looksReal.test((await r.text()).slice(0, 2000))) exposed.push(new URL(root + file).pathname);
    } catch {
      // Sem resposta: não está exposto.
    }
  }
  add('exposed', 'Arquivos internos protegidos', exposed.length === 0, exposed.length ? `Acessível publicamente: ${exposed.join(' e ')}.` : '/.env e /.git não estão acessíveis.', 'critical', 'Bloqueie o acesso e tire os arquivos da pasta publicada. Considere vazadas todas as senhas e chaves que estavam neles e troque-as.');

  return { checks, framable: !h['x-frame-options'] && !frameAncestors, local, server: h.server ?? null };
}
