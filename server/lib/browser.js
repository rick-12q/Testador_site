import net from 'node:net';
import { chromium } from 'playwright';
import { AppError } from './errors.js';

let working = null;

function candidates() {
  if (process.env.SITEAUDIT_CHROME) return [{ name: 'SITEAUDIT_CHROME', options: { executablePath: process.env.SITEAUDIT_CHROME } }];
  return [
    { name: 'Chromium do Playwright', options: {} },
    { name: 'Google Chrome', options: { channel: 'chrome' } },
    { name: 'Microsoft Edge', options: { channel: 'msedge' } },
  ];
}

/** Usa o Chromium do Playwright e, se não estiver instalado, o Chrome ou o Edge do computador. */
export async function launchBrowser({ headless = true, args = [] } = {}) {
  const errors = [];
  for (const c of working ? [working, ...candidates().filter((x) => x.name !== working.name)] : candidates()) {
    try {
      const browser = await chromium.launch({ headless, args, ...c.options });
      working = c;
      return browser;
    } catch (error) {
      errors.push(`${c.name}: ${error.message.split('\n')[0]}`);
    }
  }
  const failure = new AppError('Nenhum navegador disponível para rodar os testes. Execute "npx playwright install chromium" na pasta do projeto e tente de novo.', 503);
  failure.details = errors;
  throw failure;
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ipad = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** `audit: true` entra em toda auditoria; os demais ficam disponíveis no simulador. */
export const DEVICES = [
  { id: 'mobile-pequeno', name: 'Celular pequeno', kind: 'mobile', width: 360, height: 740, dpr: 2, ua: android, audit: true },
  { id: 'mobile', name: 'iPhone 15', kind: 'mobile', width: 393, height: 852, dpr: 2, ua: iphone, audit: true },
  { id: 'mobile-grande', name: 'iPhone Pro Max', kind: 'mobile', width: 430, height: 932, dpr: 2, ua: iphone },
  { id: 'android', name: 'Galaxy / Pixel', kind: 'mobile', width: 412, height: 915, dpr: 2, ua: android },
  { id: 'dobravel', name: 'Dobrável aberto', kind: 'tablet', width: 673, height: 841, dpr: 2, ua: android },
  { id: 'tablet', name: 'iPad', kind: 'tablet', width: 768, height: 1024, dpr: 1, ua: ipad, audit: true },
  { id: 'tablet-grande', name: 'iPad Pro', kind: 'tablet', width: 1024, height: 1366, dpr: 1, ua: ipad },
  { id: 'notebook', name: 'Notebook', kind: 'desktop', width: 1366, height: 768, dpr: 1, audit: true },
  { id: 'desktop', name: 'Desktop', kind: 'desktop', width: 1440, height: 900, dpr: 1, audit: true },
  { id: 'monitor', name: 'Monitor Full HD', kind: 'desktop', width: 1920, height: 1080, dpr: 1, audit: true },
];

export function deviceContext(device, { landscape = false } = {}) {
  const [width, height] = landscape && device.kind !== 'desktop' ? [device.height, device.width] : [device.width, device.height];
  const touch = device.kind !== 'desktop';
  return {
    viewport: { width, height },
    deviceScaleFactor: device.dpr,
    isMobile: touch,
    hasTouch: touch,
    userAgent: device.ua,
    ignoreHTTPSErrors: true,
    locale: 'pt-BR',
    acceptDownloads: false,
  };
}
