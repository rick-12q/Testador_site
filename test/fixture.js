import http from 'node:http';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const page = (title, body, head = '<meta name="description" content="Descrição da página ' + title + ' para o teste.">') => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="icon" href="/ok.png">${head}</head><body><main>${body}</main></body></html>`;

/** Site com defeitos conhecidos. `fixed` devolve a versão com a imagem e o link consertados. */
export async function startFixture() {
  const state = { fixed: false, hits: [] };
  const routes = {
    '/': () => page('Início', `<h1>Início</h1><nav><a href="/sobre">Sobre</a> <a href="/contato/?utm_source=x">Contato</a> <a href="/contato">Contato de novo</a> <a href="/index.html">Home</a> <a href="/sair">Sair</a> <a href="/antiga">Antiga</a> <a href="/arquivo.pdf">PDF</a> ${state.fixed ? '' : '<a href="/nao-existe">Quebrado</a>'}</nav><div id="spa"></div><script>setTimeout(()=>{document.getElementById('spa').innerHTML='<a href="/so-por-js">Página criada por JavaScript</a>'},150)</script>`),
    '/sobre': () => page('Sobre', `<h1>Sobre</h1><img src="${state.fixed ? '/ok.png' : '/sumiu.png'}" alt="Equipe"><p style="color:#bbb;background:#fff">Texto claro demais</p><a href="#nada">Seção</a>`),
    '/contato': () => page('Contato', '<h1>Contato</h1><div style="width:900px;height:20px;background:#ccc" class="largo">Largo</div><form><input type="text"></form>'),
    '/so-por-js': () => page('Só por JS', '<h1>JS</h1><script>throw new Error("falha plantada")</script>', ''),
    '/so-no-sitemap': () => page('Órfã', '<h1>Órfã</h1>'),
    '/projeto-a/': () => page('Projeto A', '<h1>A</h1><a href="sobre.html">Sobre</a> <a href="/">Domínio</a> <a href="/projeto-b/">Outro site</a>'),
    '/projeto-a/sobre.html': () => page('Sobre A', '<h1>Sobre A</h1><form><label>Nome <input style="border:1px solid #eee;background:#fff"></label></form>'),
    '/projeto-a/mapa.html': () => page('Só no sitemap A', '<h1>Mapa</h1>'),
    '/projeto-b/': () => page('Projeto B', '<h1>B</h1>'),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`/blog/${n}`, () => page(`Post ${n}`, `<h1>Post ${n}</h1>`)])),
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    state.hits.push(url.pathname);
    const send = (status, type, body, headers = {}) => { res.writeHead(status, { 'content-type': type, ...headers }); res.end(body); };
    const origin = `http://${req.headers.host}`;
    if (url.pathname === '/robots.txt') return send(200, 'text/plain', `User-agent: *\nDisallow: /blog/6\nSitemap: ${origin}/mapa-indice.xml`);
    if (url.pathname === '/mapa-indice.xml') return send(200, 'application/xml', `<sitemapindex><sitemap><loc>${origin}/mapa.xml</loc></sitemap></sitemapindex>`);
    if (url.pathname === '/mapa.xml') return send(200, 'application/xml', `<urlset>${['/', '/so-no-sitemap', ...[1, 2, 3, 4, 5, 6].map((n) => '/blog/' + n)].map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`);
    if (url.pathname === '/projeto-a/index.html') return send(200, 'text/html', routes['/projeto-a/']());
    if (url.pathname === '/projeto-a/sitemap.xml') return send(200, 'application/xml', '<urlset><url><loc>https://dominio-final.com/mapa.html</loc></url></urlset>');
    if (url.pathname === '/antiga') return send(301, 'text/plain', '', { location: '/sobre' });
    if (url.pathname === '/ok.png') return send(200, 'image/png', PNG);
    if (url.pathname === '/arquivo.pdf') return send(200, 'application/pdf', '%PDF-1.4');
    if (url.pathname === '/index.html') return send(200, 'text/html', routes['/']());
    const found = routes[url.pathname] ?? routes[url.pathname.replace(/(.)\/$/, '$1')];
    return found ? send(200, 'text/html', found()) : send(404, 'text/html', page('Não encontrada', '<h1>404</h1>'));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/`, state, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
