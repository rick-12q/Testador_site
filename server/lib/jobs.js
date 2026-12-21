import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import { resolveOptions, runAudit, summarize } from './audit.js';
import { compareAudits } from './compare.js';
import { AppError } from './errors.js';
import { auditDir, getAudit, getProject, saveAudit } from './store.js';

const jobs = new Map();
const events = new EventEmitter().setMaxListeners(0);
const waiting = [];
let active = null;

export const publicJob = ({ controller, options, ...job }) => ({ ...job, preset: options.preset, maxPages: options.maxPages });
export const listJobs = () => [...jobs.values()].filter((j) => ['queued', 'running'].includes(j.status)).map(publicJob);

export function getJob(id) {
  const job = jobs.get(id);
  if (!job) throw new AppError('Teste não encontrado. O servidor pode ter sido reiniciado.', 404);
  return job;
}

function publish(job, change) {
  Object.assign(job, change);
  events.emit(job.id, publicJob(job));
}

export async function startJob(projectId, input) {
  const project = await getProject(projectId);
  const same = [...jobs.values()].find((j) => j.projectId === projectId && ['queued', 'running'].includes(j.status));
  if (same) throw new AppError('Este projeto já está sendo testado.', 409);
  const job = {
    id: randomUUID(),
    projectId,
    projectName: project.name,
    url: project.url,
    status: 'queued',
    createdAt: new Date().toISOString(),
    progress: { phase: 'queued', message: 'Na fila', pages: [] },
    error: null,
    options: resolveOptions(input),
    controller: new AbortController(),
  };
  jobs.set(job.id, job);
  waiting.push(job);
  next();
  return job;
}

export function cancelJob(id) {
  const job = getJob(id);
  if (job.status === 'queued') {
    waiting.splice(waiting.indexOf(job), 1);
    publish(job, { status: 'canceled' });
  } else if (job.status === 'running') job.controller.abort(new AppError('Teste cancelado.'));
  return job;
}

// Um por vez: testes simultâneos disputam processador e distorcem as notas do Lighthouse.
async function next() {
  if (active || !waiting.length) return;
  const job = (active = waiting.shift());
  const dir = auditDir(job.projectId, job.id);
  publish(job, { status: 'running' });
  try {
    const project = await getProject(job.projectId);
    const result = await runAudit({ id: job.id, project, options: job.options, dir, signal: job.controller.signal, onProgress: (progress) => publish(job, { progress }) });
    job.controller.signal.throwIfAborted();
    const previous = project.audits[0] && (await getAudit(project.id, project.audits[0].id).catch(() => null));
    result.diff = previous?.version === 2 ? compareAudits(previous, result) : null;
    await saveAudit(result, summarize(result));
    publish(job, { status: 'done' });
  } catch (error) {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
    if (job.controller.signal.aborted) publish(job, { status: 'canceled' });
    else {
      if (!(error instanceof AppError)) console.error(error);
      publish(job, { status: 'error', error: error instanceof AppError ? error.message : `O teste parou por um erro inesperado: ${error.message.split('\n')[0]}` });
    }
  } finally {
    active = null;
    setTimeout(() => jobs.delete(job.id), 10 * 60e3).unref();
    next();
  }
}

export function subscribe(id, listener) {
  const job = getJob(id);
  events.on(id, listener);
  listener(publicJob(job));
  return () => events.off(id, listener);
}

export const finished = (id) =>
  new Promise((resolve) => {
    const off = subscribe(id, (job) => {
      if (!['done', 'error', 'canceled'].includes(job.status)) return;
      resolve(job);
      queueMicrotask(() => off());
    });
  });
