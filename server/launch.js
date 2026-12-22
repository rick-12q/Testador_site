/*
 * Usado pelo iniciar.bat: instala o que falta, liga o servidor em segundo plano, abre o navegador e termina.
 * Só usa módulos do próprio Node, porque roda antes do npm install.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3333;
const URL_APP = `http://127.0.0.1:${PORT}`;
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function stop(message) {
  console.error('\n' + message);
  process.exit(1);
}

function run(command) {
  return spawnSync(command, { cwd: ROOT, stdio: 'inherit', shell: true }).status === 0;
}

/** null = nada na porta; false = outro programa na porta; objeto = SiteAudit no ar. */
async function status() {
  try {
    const res = await fetch(URL_APP + '/api/health', { signal: AbortSignal.timeout(2000) });
    const body = await res.json().catch(() => null);
    return body?.app === 'SiteAudit Studio' ? body : false;
  } catch (error) {
    return error.cause?.code === 'ECONNREFUSED' ? null : false;
  }
}

function openBrowser() {
  if (process.env.SITEAUDIT_NO_BROWSER) return;
  const [command, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', URL_APP]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [URL_APP]];
  spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref();
}

function hashOf(entries) {
  const hash = createHash('sha256');
  const add = (file) => {
    if (!fs.existsSync(file)) return;
    if (fs.statSync(file).isDirectory()) for (const name of fs.readdirSync(file).sort()) add(path.join(file, name));
    else hash.update(path.relative(ROOT, file)).update(fs.readFileSync(file));
  };
  entries.forEach((e) => add(path.join(ROOT, e)));
  return hash.digest('hex');
}

/** Repete a etapa só quando os arquivos de que ela depende mudaram. */
function once(stamp, inputs, task) {
  const file = path.join(ROOT, stamp);
  const hash = hashOf(inputs);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === hash) return;
  task();
  fs.writeFileSync(file, hash);
}

let current = await status();
if (current === false) stop(`A porta ${PORT} está ocupada por outro programa. Feche-o e tente de novo.`);
if (current && current.version !== version) {
  console.log('Fechando a versão anterior...');
  await fetch(URL_APP + '/api/shutdown', { method: 'POST' }).catch(() => {});
  for (let i = 0; i < 20 && current; i++) {
    await pause(500);
    current = await status();
  }
  if (current) stop('Uma versão antiga do SiteAudit continua aberta. Feche a janela preta dela e abra o iniciar.bat de novo.');
}

if (!current) {
  once('node_modules/.siteaudit', ['package-lock.json'], () => {
    console.log('Instalando. Só acontece na primeira vez ou depois de uma atualização, e pode levar alguns minutos.\n');
    if (!run('npm install --no-audit --no-fund')) stop('A instalação falhou. Confira a internet e tente de novo.');
    if (!run('npx playwright install chromium')) console.log('Chromium não instalado. Será usado o Chrome ou o Edge deste computador.');
  });
  once('dist/.siteaudit', ['src', 'public', 'index.html', 'vite.config.ts', 'package.json', 'package-lock.json'], () => {
    console.log('Preparando a interface...');
    if (!run('npm run build')) stop('Não foi possível preparar a interface.');
  });

  const dataDir = process.env.SITEAUDIT_DATA ? path.resolve(process.env.SITEAUDIT_DATA) : path.join(ROOT, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const logFile = path.join(dataDir, 'servidor.log');
  const log = fs.openSync(logFile, 'w');
  // detached + windowsHide: o servidor ganha um console próprio e invisível, e sobrevive ao fechamento desta janela.
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
  let dead = false;
  server.on('exit', () => { dead = true; });
  server.on('error', () => { dead = true; });
  for (let i = 0; i < 60 && !dead && !current; i++) {
    await pause(500);
    current = await status();
  }
  if (!current) stop(`O servidor não iniciou:\n${fs.readFileSync(logFile, 'utf8').slice(-2000)}`);
  server.unref();
}

openBrowser();
await pause(300);
process.exit(0);
