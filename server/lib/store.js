import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { AppError } from './errors.js';
import { normalizeInput, scopeOf } from './urls.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DATA_ROOT = process.env.SITEAUDIT_DATA ? path.resolve(process.env.SITEAUDIT_DATA) : path.join(HERE, '..', '..', 'data');
export const PROJECTS_DIR = path.join(DATA_ROOT, 'projects');
const FOLDERS_FILE = path.join(DATA_ROOT, 'folders.json');
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function assertId(id) {
  if (!UUID.test(String(id))) throw new AppError('Identificador inválido.');
  return String(id);
}

export const projectDir = (id) => path.join(PROJECTS_DIR, assertId(id));
export const auditDir = (projectId, auditId) => path.join(projectDir(projectId), 'audits', assertId(auditId));

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return fallback;
    throw error;
  }
}

/** Grava em arquivo temporário e renomeia, para uma queda no meio da escrita não corromper o histórico. */
export async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2));
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(tmp, file);
    } catch (error) {
      // No Windows, antivírus e indexador seguram o arquivo por alguns milissegundos.
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
        await fs.rm(tmp, { force: true });
        throw error;
      }
      await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
    }
  }
}

// Uma fila por arquivo evita que duas edições simultâneas sobrescrevam uma à outra.
const queues = new Map();
function exclusive(key, task) {
  const run = (queues.get(key) ?? Promise.resolve()).then(task, task);
  const settled = run.catch(() => {});
  queues.set(key, settled);
  settled.then(() => queues.get(key) === settled && queues.delete(key));
  return run;
}

const cleanName = (value, fallback) => String(value ?? '').trim().slice(0, 100) || fallback;

export async function listProjects() {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
  const entries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true });
  const projects = await Promise.all(
    entries.filter((e) => e.isDirectory() && UUID.test(e.name)).map((e) => readJson(path.join(PROJECTS_DIR, e.name, 'project.json'), null)),
  );
  return projects
    .filter(Boolean)
    .map((p) => ({ folderId: null, ...p, audits: p.audits ?? [] }))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

export async function getProject(id) {
  const project = await readJson(path.join(projectDir(id), 'project.json'), null);
  if (!project) throw new AppError('Projeto não encontrado.', 404);
  return { folderId: null, ...project, audits: project.audits ?? [] };
}

/** Em domínio compartilhado, a pasta diz mais que o domínio: ".../Site_Rick/" vira "Site Rick". */
function nameFrom(href) {
  const folder = scopeOf(href).split('/').filter(Boolean).pop();
  return folder ? decodeURIComponent(folder).replace(/[_-]+/g, ' ') : new URL(href).hostname.replace(/^www\./, '');
}

export async function createProject({ name, url, folderId }) {
  const href = normalizeInput(url);
  if (folderId) await requireFolder(folderId);
  const now = new Date().toISOString();
  const project = {
    id: randomUUID(),
    name: cleanName(name, nameFrom(href)),
    url: href,
    folderId: folderId || null,
    createdAt: now,
    updatedAt: now,
    audits: [],
  };
  await writeJson(path.join(projectDir(project.id), 'project.json'), project);
  return project;
}

export function updateProject(id, change) {
  assertId(id);
  return exclusive(id, async () => {
    const project = await getProject(id);
    const next = { ...project, ...(await change(project)), id, updatedAt: new Date().toISOString() };
    await writeJson(path.join(projectDir(id), 'project.json'), next);
    return next;
  });
}

export const editProject = (id, body) =>
  updateProject(id, async (project) => {
    const patch = {};
    if (body.name !== undefined) patch.name = cleanName(body.name, project.name);
    if (body.url !== undefined) patch.url = normalizeInput(body.url);
    if (body.folderId !== undefined) {
      if (body.folderId) await requireFolder(body.folderId);
      patch.folderId = body.folderId || null;
    }
    return patch;
  });

export async function deleteProject(id) {
  await getProject(id);
  await exclusive(id, () => fs.rm(projectDir(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
}

export async function saveAudit(result, summary) {
  await writeJson(path.join(auditDir(result.projectId, result.id), 'result.json'), result);
  return updateProject(result.projectId, (p) => ({ audits: [summary, ...p.audits.filter((a) => a.id !== summary.id)] }));
}

export async function getAudit(projectId, auditId) {
  const audit = await readJson(path.join(auditDir(projectId, auditId), 'result.json'), null);
  if (!audit) throw new AppError('Teste não encontrado.', 404);
  return audit;
}

export async function deleteAudit(projectId, auditId) {
  await getAudit(projectId, auditId);
  await updateProject(projectId, (p) => ({ audits: p.audits.filter((a) => a.id !== auditId) }));
  await fs.rm(auditDir(projectId, auditId), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

export const listFolders = () => readJson(FOLDERS_FILE, []);

async function requireFolder(id) {
  const folder = (await listFolders()).find((f) => f.id === id);
  if (!folder) throw new AppError('Pasta não encontrada.', 404);
  return folder;
}

const changeFolders = (task) =>
  exclusive('folders', async () => {
    const folders = await listFolders();
    const result = await task(folders);
    await writeJson(FOLDERS_FILE, folders);
    return result;
  });

export const createFolder = (name) =>
  changeFolders((folders) => {
    const folder = { id: randomUUID(), name: cleanName(name, 'Nova pasta'), createdAt: new Date().toISOString() };
    folders.push(folder);
    return folder;
  });

export const renameFolder = (id, name) =>
  changeFolders((folders) => {
    const folder = folders.find((f) => f.id === id);
    if (!folder) throw new AppError('Pasta não encontrada.', 404);
    folder.name = cleanName(name, folder.name);
    return folder;
  });

/** Excluir a pasta não exclui os projetos: eles voltam para "Sem pasta". */
export async function deleteFolder(id) {
  await requireFolder(id);
  for (const p of await listProjects()) if (p.folderId === id) await updateProject(p.id, () => ({ folderId: null }));
  await changeFolders((folders) => {
    const index = folders.findIndex((f) => f.id === id);
    if (index >= 0) folders.splice(index, 1);
  });
}
