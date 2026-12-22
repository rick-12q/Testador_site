import { VISION, emulateVision } from './colors.js';
import { DEVICES, deviceContext, launchBrowser } from './browser.js';
import { explainError } from './audit.js';
import { AppError } from './errors.js';
import { scrollThrough } from './probes.js';
import { normalizeInput } from './urls.js';

const windows = new Set();

function pick(body) {
  const device = DEVICES.find((d) => d.id === body.device);
  if (!device) throw new AppError('Aparelho desconhecido.');
  return { device, url: normalizeInput(body.url), options: deviceContext(device, { landscape: Boolean(body.landscape) }) };
}

export async function simulateShot(body) {
  const { url, options } = pick(body);
  const browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ ...options, colorScheme: body.dark ? 'dark' : 'light' })).newPage();
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 40000 });
    } catch (error) {
      throw new AppError(explainError(error));
    }
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    if (body.fullPage) await page.evaluate(scrollThrough).catch(() => {});
    const vision = VISION.find((v) => v.id === body.vision);
    if (vision) await emulateVision(page, vision.type);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const shot = { type: 'jpeg', quality: 82, animations: 'disabled' };
    if (body.fullPage && height > 8000) return await page.screenshot({ ...shot, scale: 'css', fullPage: true, clip: { x: 0, y: 0, width: options.viewport.width, height: 8000 } });
    return await page.screenshot({ ...shot, fullPage: Boolean(body.fullPage) });
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Abre uma janela de verdade, com toque, tamanho e identificação do aparelho. Funciona em sites que proíbem iframe. */
export async function openWindow(body) {
  const { url, options } = pick(body);
  let browser;
  try {
    browser = await launchBrowser({ headless: false });
  } catch (error) {
    throw new AppError(process.platform === 'linux' && !process.env.DISPLAY ? 'Não há tela disponível neste computador para abrir a janela.' : error.message, 503);
  }
  windows.add(browser);
  browser.on('disconnected', () => windows.delete(browser));
  const page = await (await browser.newContext({ ...options, acceptDownloads: true })).newPage();
  page.on('close', () => browser.close().catch(() => {}));
  await page.goto(url, { waitUntil: 'commit', timeout: 40000 }).catch(async (error) => {
    await browser.close().catch(() => {});
    throw new AppError(explainError(error));
  });
}

export const closeWindows = () => Promise.all([...windows].map((b) => b.close().catch(() => {})));
