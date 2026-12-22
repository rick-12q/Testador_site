import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESETS } from './lib/audit.js';
import { DEVICES } from './lib/browser.js';
import { VISION } from './lib/colors.js';
import { AppError } from './lib/errors.js';
import { cancelJob, finished, getJob, listJobs, publicJob, startJob, subscribe } from './lib/jobs.js';
import { buildPrompt } from './lib/prompt.js';
import { FORMATS } from './lib/report.js';
import { closeWindows, openWindow, simulateShot } from './lib/simulate.js';
import * as store from './lib/store.js';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
export const { version: VERSION } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
// O Express 4 não captura rejeições de handlers async: sem isto, um erro derruba o processo.
const route = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

export function createApp({ onShutdown = () => {} } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((_, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    next();
  });

  // A API apaga projetos e abre navegadores: só aceita a própria interface, não outros sites abertos no navegador.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    let originOk = true;
    if (origin) {
      try {
        originOk = LOCAL.test(new URL(origin).host);
      } catch {
        originOk = false;
      }
    }
    if (!LOCAL.test(req.headers.host ?? '') || !originOk || (req.headers['sec-fetch-site'] === 'cross-site' && req.method !== 'GET')) return res.status(403).json({ error: 'Acesso permitido só a partir deste computador.' });
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/reports/:projectId/audits/:auditId/:file', route((req, res) => {
    if (!/^[\w-]+\.jpg$/.test(req.params.file)) throw new AppError('Arquivo não encontrado.', 404);
    res.set('Cache-Control', 'private, max-age=31536000, immutable');
    res.sendFile(req.params.file, { root: store.auditDir(req.params.projectId, req.params.auditId) }, (error) => error && !res.headersSent && res.sendStatus(404));
  }));

  app.get('/api/health', (_, res) => res.json({ ok: true, app: 'SiteAudit Studio', version: VERSION }));
  app.post('/api/shutdown', route(async (_, res) => {
    const ending = listJobs().map((job) => { const done = finished(job.id); cancelJob(job.id); return done; });
    await Promise.race([Promise.all([...ending, closeWindows()]), new Promise((r) => setTimeout(r, 4000))]);
    res.on('finish', () => setTimeout(onShutdown, 100));
    res.set('Connection', 'close').json({ ok: true });
  }));
  app.get('/api/config', (_, res) => res.json({ version: VERSION, vision: VISION.map(({ id, name }) => ({ id, name })), presets: PRESETS, devices: DEVICES.map(({ ua, ...d }) => d) }));

  app.get('/api/folders', route(async (_, res) => res.json(await store.listFolders())));
  app.post('/api/folders', route(async (req, res) => res.status(201).json(await store.createFolder(req.body.name))));
  app.patch('/api/folders/:id', route(async (req, res) => res.json(await store.renameFolder(req.params.id, req.body.name))));
  app.delete('/api/folders/:id', route(async (req, res) => { await store.deleteFolder(req.params.id); res.json({ ok: true }); }));

  app.get('/api/projects', route(async (_, res) => res.json(await store.listProjects())));
  app.post('/api/projects', route(async (req, res) => res.status(201).json(await store.createProject(req.body))));
  app.get('/api/projects/:id', route(async (req, res) => res.json(await store.getProject(req.params.id))));
  app.patch('/api/projects/:id', route(async (req, res) => res.json(await store.editProject(req.params.id, req.body))));
  app.delete('/api/projects/:id', route(async (req, res) => {
    const job = listJobs().find((j) => j.projectId === req.params.id);
    if (job) { const done = finished(job.id); cancelJob(job.id); await done; }
    await store.deleteProject(req.params.id);
    res.json({ ok: true });
  }));

  app.post('/api/projects/:id/audits', route(async (req, res) => res.status(202).json(publicJob(await startJob(req.params.id, req.body)))));
  app.get('/api/projects/:id/audits/:auditId', route(async (req, res) => res.json(await store.getAudit(req.params.id, req.params.auditId))));
  app.delete('/api/projects/:id/audits/:auditId', route(async (req, res) => { await store.deleteAudit(req.params.id, req.params.auditId); res.json({ ok: true }); }));
  app.post('/api/projects/:id/audits/:auditId/prompt', route(async (req, res) => {
    const audit = await store.getAudit(req.params.id, req.params.auditId);
    const wanted = new Set(Array.isArray(req.body.issues) ? req.body.issues : []);
    const issues = audit.issues.filter((i) => wanted.has(i.id));
    if (!issues.length) throw new AppError('Escolha pelo menos um problema.');
    res.json({ prompt: buildPrompt(audit, issues) });
  }));
  const exportAudit = route(async (req, res) => {
    const format = req.params.format ?? 'pdf';
    const target = Object.hasOwn(FORMATS, format) ? FORMATS[format] : null;
    if (!target) throw new AppError('Formato desconhecido.');
    const audit = await store.getAudit(req.params.id ?? req.body.projectId, req.params.auditId ?? req.body.id);
    const body = await target.build(audit);
    const slug = audit.projectName.normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'site';
    const inline = req.query.view === '1' && format === 'html';
    res.type(target.type).set('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="relatorio-${slug}-${audit.createdAt.slice(0, 10)}.${format}"`);
    if (inline) res.set('Content-Security-Policy', "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'");
    res.send(body);
  });
  app.get('/api/projects/:id/audits/:auditId/export/:format', exportAudit);

  app.get('/api/jobs', (_, res) => res.json(listJobs()));
  app.post('/api/jobs/:id/cancel', route((req, res) => res.json(publicJob(cancelJob(req.params.id)))));
  app.get('/api/jobs/:id/events', route((req, res) => {
    getJob(req.params.id);
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
    res.flushHeaders();
    const off = subscribe(req.params.id, (job) => res.write(`data: ${JSON.stringify(job)}\n\n`));
    const beat = setInterval(() => res.write(': vivo\n\n'), 20000);
    req.on('close', () => { clearInterval(beat); off(); });
  }));

  app.post('/api/simulate', route(async (req, res) => res.type('jpeg').send(await simulateShot(req.body))));
  app.post('/api/simulate/open', route(async (req, res) => { await openWindow(req.body); res.json({ ok: true }); }));

  // Rotas da versão 1, mantidas para quem já as usa em scripts.
  app.get('/api/audits/:id', route(async (req, res) => {
    const project = await store.getProject(req.params.id);
    res.json((await Promise.all(project.audits.map((a) => store.getAudit(project.id, a.id).catch(() => null)))).filter(Boolean));
  }));
  app.get('/api/audit/:id/:auditId', route(async (req, res) => res.json(await store.getAudit(req.params.id, req.params.auditId))));
  app.post('/api/audit', route(async (req, res) => {
    const project = req.body.projectId ? await store.getProject(req.body.projectId) : await store.createProject({ url: req.body.url });
    const job = await startJob(project.id, req.body.options);
    const end = await finished(job.id);
    if (end.status !== 'done') throw new AppError(end.error ?? 'Teste cancelado.');
    res.json(await store.getAudit(project.id, job.id));
  }));
  app.post('/api/report/pdf', exportAudit);

  app.use('/api', (_, res) => res.status(404).json({ error: 'Rota não encontrada.' }));
  app.use(express.static(DIST));
  // Sem a interface compilada (npm run dev), este endereço só tem a API: explica em vez de "Cannot GET /".
  app.get('/', (_, res) => res.type('html').send('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>SiteAudit Studio</title><body style="font:18px/1.6 system-ui;max-width:32em;margin:15vh auto;padding:0 20px"><h1>O servidor está funcionando</h1><p>Se você usou <b>npm run dev</b>, a interface está em <a href="http://127.0.0.1:5173">127.0.0.1:5173</a>.</p><p>Para usá-la neste endereço, feche o terminal e rode <b>npm start</b>.</p>'));

  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status ?? 500;
    if (status >= 500 && !(error instanceof AppError)) console.error(error);
    res.status(status).json({ error: error instanceof AppError ? error.message : status < 500 ? 'Pedido inválido.' : `Erro interno: ${String(error.message).split('\n')[0]}` });
  });
  return app;
}
