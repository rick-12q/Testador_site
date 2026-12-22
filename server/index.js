import { VERSION, createApp } from './app.js';
import { closeWindows } from './lib/simulate.js';

const PORT = Number(process.env.PORT) || 3333;

// Navegador e Lighthouse podem rejeitar promessas depois de encerrados: registra e segue no ar.
process.on('unhandledRejection', (error) => console.error('[erro em segundo plano]', error?.message ?? error));

const server = createApp({ onShutdown: () => process.exit(0) }).listen(PORT, '127.0.0.1', () => {
  console.log(`SiteAudit Studio ${VERSION} em http://127.0.0.1:${PORT}`);
});
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `A porta ${PORT} já está em uso. Encerre o outro SiteAudit ou rode com PORT=3334.` : error);
  process.exit(1);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => closeWindows().finally(() => process.exit(0)));
