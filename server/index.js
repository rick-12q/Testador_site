import { spawn } from 'node:child_process';
import { VERSION, createApp } from './app.js';
import { closeWindows } from './lib/simulate.js';

const PORT = Number(process.env.PORT) || 3333;

// Navegador e Lighthouse podem rejeitar promessas depois de encerrados: registra e segue no ar.
process.on('unhandledRejection', (error) => console.error('[erro em segundo plano]', error?.message ?? error));

const server = createApp().listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`SiteAudit Studio ${VERSION} em ${url}`);
  if (!process.argv.includes('--open')) return;
  const [command, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
});
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `A porta ${PORT} já está em uso. Feche a outra janela do SiteAudit (Ctrl+C no terminal) ou rode com PORT=3334.` : error);
  process.exit(1);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => closeWindows().finally(() => process.exit(0)));
