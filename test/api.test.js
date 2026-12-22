import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startFixture } from './fixture.js';

const data = await fs.mkdtemp(path.join(os.tmpdir(), 'siteaudit-'));
process.env.SITEAUDIT_DATA = data;
const { createApp } = await import('../server/app.js');

let site, server, base;
before(async () => {
  site = await startFixture();
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await site.close();
  server.closeAllConnections();
  server.close();
  await fs.rm(data, { recursive: true, force: true });
});

const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};
async function wait(jobId) {
  const res = await fetch(`${base}/api/jobs/${jobId}/events`);
  let text = '';
  let last;
  for await (const chunk of res.body) {
    text += Buffer.from(chunk).toString();
    const parts = text.split('\n\n');
    text = parts.pop();
    for (const p of parts) if (p.startsWith('data: ')) last = JSON.parse(p.slice(6));
    if (['done', 'error', 'canceled'].includes(last?.status)) break;
  }
  return last;
}

test('endereço inválido devolve mensagem e o servidor continua no ar', async () => {
  const bad = await call('POST', '/api/projects', { url: 'isso nao e site' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /não é um endereço válido/);
  assert.equal((await call('GET', '/api/health')).status, 200);
  assert.equal((await call('GET', '/api/projects/..%2f..')).status, 400);
});

test('recusa pedidos vindos de outros sites', async () => {
  const attack = await fetch(base + '/api/projects', { method: 'POST', headers: { origin: 'https://golpe.com', 'content-type': 'application/json' }, body: '{"url":"a.com"}' });
  assert.equal(attack.status, 403);
  const status = await new Promise((resolve) => http.get({ port: server.address().port, path: '/api/projects', headers: { host: 'golpe.com' } }, (r) => { r.resume(); resolve(r.statusCode); }));
  assert.equal(status, 403);
});

test('pastas: criar, mover, renomear e excluir sem perder o projeto', async () => {
  const folder = (await call('POST', '/api/folders', { name: 'Clientes' })).body;
  const project = (await call('POST', '/api/projects', { url: 'exemplo.com.br' })).body;
  assert.equal(project.name, 'exemplo.com.br');
  assert.equal((await call('PATCH', `/api/projects/${project.id}`, { folderId: folder.id, name: 'Exemplo' })).body.folderId, folder.id);
  assert.equal((await call('PATCH', `/api/folders/${folder.id}`, { name: 'Ativos' })).body.name, 'Ativos');
  await call('DELETE', `/api/folders/${folder.id}`);
  const kept = (await call('GET', `/api/projects/${project.id}`)).body;
  assert.deepEqual([kept.name, kept.folderId], ['Exemplo', null]);
  await call('DELETE', `/api/projects/${project.id}`);
  assert.equal((await call('GET', `/api/projects/${project.id}`)).status, 404);
});

test('site fora do ar vira erro claro, sem relatório falso', async () => {
  const project = (await call('POST', '/api/projects', { url: 'http://127.0.0.1:9' })).body;
  const end = await wait((await call('POST', `/api/projects/${project.id}/audits`, {})).body.id);
  assert.equal(end.status, 'error');
  assert.ok(end.error.length > 10);
  assert.equal((await call('GET', `/api/projects/${project.id}`)).body.audits.length, 0);
});

test('auditoria completa: descobre o site inteiro, acha os defeitos, exporta e compara', { timeout: 400000 }, async () => {
  const project = (await call('POST', '/api/projects', { url: site.url, name: 'Site de teste' })).body;
  const first = (await call('POST', `/api/projects/${project.id}/audits`, { lighthousePages: 1 })).body;
  assert.equal((await call('POST', `/api/projects/${project.id}/audits`, {})).status, 409);
  const end = await wait(first.id);
  assert.equal(end.status, 'done', end.error);
  const audit = (await call('GET', `/api/projects/${project.id}/audits/${first.id}`)).body;

  const paths = audit.pages.map((p) => p.path.replace(/(.)\/$/, '$1')).sort();
  assert.deepEqual(paths, ['/', '/blog/1', '/blog/2', '/blog/3', '/blog/4', '/blog/5', '/blog/6', '/contato', '/nao-existe', '/so-no-sitemap', '/so-por-js', '/sobre']);
  assert.ok(!site.state.hits.includes('/sair'), 'não pode clicar em sair');
  assert.equal(audit.pages[0].path, '/');

  const by = Object.fromEntries(audit.issues.map((i) => [i.id, i]));
  const on = (id, p) => assert.ok(by[id]?.pages.some((u) => new URL(u).pathname.startsWith(p)), `${id} em ${p}; achados: ${Object.keys(by)}`);
  on('image-broken', '/sobre');
  on('axe-color-contrast', '/sobre');
  on('axe-label', '/contato');
  on('anchor-dead', '/sobre');
  on('overflow', '/contato');
  on('js-error', '/so-por-js');
  on('description-missing', '/so-por-js');
  on('page-error', '/nao-existe');
  on('link-broken', '/');
  on('orphan', '/so-no-sitemap');
  on('robots-blocked', '/blog/6');
  const failing = audit.colors.pairs.find((p) => p.fg === '#bbbbbb');
  assert.ok(!failing.ok && failing.suggestion.ratio >= 4.5);
  assert.ok(audit.colors.pairs.some((p) => p.ok));
  assert.match(by['axe-color-contrast'].fix, /#bbbbbb/);
  assert.equal(audit.colors.vision.length, 5);
  assert.ok(by['sec-csp']);
  assert.ok(!by['sec-exposed']);
  assert.match(by.overflow.evidence.map((e) => e.html).join(), /largo/);
  for (const device of ['mobile', 'desktop']) for (const key of ['performance', 'accessibility', 'best-practices', 'seo']) assert.equal(typeof audit.scores[device][key], 'number', `${device} ${key}`);
  assert.equal(audit.pages[0].screenshots.length, 6);
  assert.equal((await call('GET', `/reports/${project.id}/audits/${first.id}/${audit.pages[0].screenshots[0].file}`)).status, 200);

  const pdf = await call('GET', `/api/projects/${project.id}/audits/${first.id}/export/pdf`);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  const html = (await call('GET', `/api/projects/${project.id}/audits/${first.id}/export/html`)).body.toString();
  assert.ok(html.includes('data:image/jpeg') && !/src="(?!data:)/.test(html), 'HTML precisa ser autônomo');
  const { prompt } = (await call('POST', `/api/projects/${project.id}/audits/${first.id}/prompt`, { issues: ['image-broken', 'overflow'] })).body;
  assert.match(prompt, /sumiu\.png/);

  site.state.fixed = true;
  const second = (await call('POST', `/api/projects/${project.id}/audits`, { onlyUrls: [site.url + 'sobre'], lighthousePages: 0 })).body;
  assert.equal((await wait(second.id)).status, 'done');
  const retest = (await call('GET', `/api/projects/${project.id}/audits/${second.id}`)).body;
  const fixed = retest.diff.fixed.map((f) => f.id);
  assert.ok(fixed.includes('image-broken'));
  assert.ok(!fixed.includes('overflow'), 'página não retestada não conta como corrigida');
});

test('site dentro de uma pasta: não sai dela', { timeout: 120000 }, async () => {
  const project = (await call('POST', '/api/projects', { url: site.url + 'projeto-a/index.html' })).body;
  assert.equal(project.name, 'projeto a');
  const job = (await call('POST', `/api/projects/${project.id}/audits`, { lighthousePages: 0 })).body;
  assert.equal((await wait(job.id)).status, 'done');
  const audit = (await call('GET', `/api/projects/${project.id}/audits/${job.id}`)).body;
  assert.deepEqual(audit.pages.map((p) => p.path).sort(), ['/projeto-a/index.html', '/projeto-a/mapa.html', '/projeto-a/sobre.html']);
  assert.equal(audit.crawl.scope, '/projeto-a/');
  assert.ok(audit.crawl.skipped.some((s) => s.url.endsWith('/projeto-b/')));
  assert.ok(audit.issues.some((i) => i.id === 'field-contrast'));
  assert.ok(!audit.issues.some((i) => ['robots-missing', 'sitemap-missing', 'link-broken'].includes(i.id)));
});

test('cancelar encerra o teste e não deixa resultado', { timeout: 60000 }, async () => {
  const project = (await call('POST', '/api/projects', { url: site.url })).body;
  const job = (await call('POST', `/api/projects/${project.id}/audits`, {})).body;
  setTimeout(() => call('POST', `/api/jobs/${job.id}/cancel`), 2500);
  assert.equal((await wait(job.id)).status, 'canceled');
  assert.equal((await call('GET', `/api/projects/${project.id}`)).body.audits.length, 0);
});

test('simulador devolve a imagem do aparelho pedido', async () => {
  const shot = await call('POST', '/api/simulate', { url: site.url, device: 'mobile', landscape: true });
  assert.equal(shot.status, 200);
  assert.equal(shot.body.readUInt16BE(0), 0xffd8);
  assert.equal((await call('POST', '/api/simulate', { url: site.url, device: 'geladeira' })).status, 400);
});
