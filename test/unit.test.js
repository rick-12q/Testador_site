import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, nearestPassing } from '../server/lib/colors.js';
import { compareAudits } from '../server/lib/compare.js';
import { Frontier, blockedByRobots, parseRobots, parseSitemap } from '../server/lib/discovery.js';
import { buildPrompt } from '../server/lib/prompt.js';
import { buildCsv } from '../server/lib/report.js';
import { cleanUrl, normalizeInput, pageKey, sameSite, scopeOf, templateOf } from '../server/lib/urls.js';

test('aceita endereço sem https e recusa o que não é site', () => {
  assert.equal(normalizeInput('meusite.com.br'), 'https://meusite.com.br/');
  assert.equal(normalizeInput(' localhost:5173/x '), 'http://localhost:5173/x');
  assert.equal(normalizeInput('http://a.com'), 'http://a.com/');
  for (const bad of ['', 'nada', 'javascript:alert(1)', 'file:///etc/passwd', 'ftp://a.com', 'https://u:s@a.com']) assert.throws(() => normalizeInput(bad), { status: 400 }, bad);
});

test('reconhece a mesma página escrita de formas diferentes', () => {
  const key = pageKey('https://www.a.com/sobre/');
  assert.equal(pageKey('http://a.com/sobre'), key);
  assert.equal(pageKey(cleanUrl('https://a.com/sobre?utm_source=x#time')), key);
  assert.equal(pageKey('https://a.com/index.html'), pageKey('https://a.com/'));
  assert.notEqual(pageKey(cleanUrl('https://a.com/#/sobre')), pageKey(cleanUrl('https://a.com/#/contato')));
  assert.ok(sameSite('https://www.a.com', 'http://a.com/x'));
  assert.ok(!sameSite('https://a.com.golpe.com', 'https://a.com'));
});

test('lê sitemap e ignora HTML devolvido no lugar dele', () => {
  assert.deepEqual(parseSitemap('<urlset><url><loc> https://a.com/?a=1&amp;b=2 </loc><image:image><image:loc>https://a.com/i.jpg</image:loc></image:image></url></urlset>').locs, ['https://a.com/?a=1&b=2']);
  assert.equal(parseSitemap('<!doctype html><html></html>'), null);
});

test('robots.txt: vale a regra mais específica', () => {
  const { rules, sitemaps } = parseRobots('User-agent: Outro\nDisallow: /\n\nUser-agent: *\nDisallow: /privado\nAllow: /privado/ok\nDisallow: /*.php$\nSitemap: https://a.com/s.xml');
  assert.deepEqual(sitemaps, ['https://a.com/s.xml']);
  assert.ok(blockedByRobots(rules, 'https://a.com/privado/x'));
  assert.ok(!blockedByRobots(rules, 'https://a.com/privado/ok'));
  assert.ok(blockedByRobots(rules, 'https://a.com/a.php'));
  assert.ok(!blockedByRobots(rules, 'https://a.com/'));
});

test('a fila varia os modelos de página e evita armadilhas', () => {
  const f = new Frontier('https://a.com/');
  f.add('/', { source: 'home' });
  for (let i = 0; i < 50; i++) f.add(`/produto/${i}`, { depth: 1 });
  f.add('/contato', { depth: 1 });
  f.add('/blog/a', { depth: 2 });
  assert.deepEqual([1, 2, 3, 4].map(() => new URL(f.next().url).pathname), ['/', '/produto/0', '/contato', '/blog/a']);
  assert.equal(f.add('/sair'), false);
  assert.equal(f.add('/foto.jpg'), false);
  assert.equal(f.add('https://outro.com/'), false);
  for (let i = 0; i < 30; i++) f.add(`/agenda?mes=${i}`);
  assert.equal([...f.known.values()].filter((e) => e.url.includes('agenda')).length, 8);
  assert.equal(templateOf('https://a.com/blog/x'), templateOf('https://a.com/blog/y'));
});

const audit = (issues, pages, extra = {}) => ({ id: 'x', url: 'https://a.com/', createdAt: '2026-01-01T00:00:00Z', options: {}, links: {}, security: { checks: [{}] }, pages: pages.map((url) => ({ url, ok: true, axe: {}, lighthouse: {} })), issues, ...extra });
const issue = (id, pages, source = 'page') => ({ id, title: id, description: '', category: 'SEO', severity: 'serious', source, pages, evidence: [], count: 1, fix: '' });

test('comparação só dá por corrigido o que foi testado de novo', () => {
  const before = audit([issue('a', ['https://a.com/x']), issue('b', ['https://a.com/y']), issue('lh-z', ['https://a.com/x'], 'lighthouse')], ['https://a.com/x', 'https://a.com/y']);
  const now = audit([issue('c', ['https://a.com/x'])], ['https://a.com/x'], { options: { onlyUrls: ['https://a.com/x'] } });
  const diff = compareAudits(before, now);
  assert.deepEqual(diff.fixed.map((f) => f.id), ['a']);
  assert.deepEqual(diff.fresh, ['c']);
});

test('prompt restringe o escopo e o CSV não vira fórmula', () => {
  const item = { ...issue('a', ['https://a.com/x']), evidence: [{ page: 'https://a.com/x', selector: 'main > p', html: '<p>', detail: '=HYPERLINK("x")' }] };
  const data = audit([item], ['https://a.com/x']);
  const prompt = buildPrompt(data, [item]);
  assert.match(prompt, /EXCLUSIVAMENTE o problema/);
  assert.match(prompt, /main > p/);
  assert.match(buildCsv(data), /"'=HYPERLINK\(""x""\)"/);
});

test('o escopo é a pasta do site, não o domínio inteiro', () => {
  assert.equal(scopeOf('https://rick-12q.github.io/Site_Rick/index.html'), '/Site_Rick/');
  assert.equal(scopeOf('https://rick-12q.github.io/Site_Rick'), '/Site_Rick/');
  assert.equal(scopeOf('https://rick-12q.github.io/Site_Rick/projetos/a.html'), '/Site_Rick/');
  assert.equal(scopeOf('https://a.com/pt/'), '/pt/');
  assert.equal(scopeOf('https://a.com/sobre'), '/');
  const f = new Frontier('https://a.github.io/Site/', { scope: '/Site/' });
  assert.ok(f.add('/Site/x.html'));
  assert.equal(f.add('/Site_2/'), false);
  assert.equal(f.add('/'), false);
});

test('contraste e cor sugerida', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(Math.round(contrast('#767676', '#ffffff') * 100) / 100, 4.54);
  for (const [fg, bg] of [['#bbbbbb', '#ffffff'], ['#3355ff', '#112244'], ['#808080', '#808080']]) assert.ok(contrast(nearestPassing(fg, bg, 4.5), bg) >= 4.5);
});
