/* Contas de cor segundo a WCAG 2.2. */
const parse = (hex) => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const luminance = (hex) => {
  const [r, g, b] = parse(hex).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Cor mais próxima da original que atinge o contraste: escurece ou clareia aos poucos, mantendo o tom. */
export function nearestPassing(color, against, required) {
  const origin = parse(color);
  const options = [];
  for (const target of [0, 255]) {
    for (let step = 1; step <= 100; step++) {
      const candidate = toHex(origin.map((v) => v + ((target - v) * step) / 100));
      if (contrast(candidate, against) >= required) {
        options.push({ candidate, step });
        break;
      }
    }
  }
  return options.sort((a, b) => a.step - b.step)[0]?.candidate ?? null;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Reúne todas as combinações de texto e fundo medidas pelo axe no site inteiro. */
export class ColorBook {
  constructor() {
    this.pairs = new Map();
    this.review = [];
    this.pages = 0;
  }

  add(page, axe) {
    this.pages++;
    for (const group of [axe.violations, axe.passes]) {
      for (const node of group.find((r) => r.id === 'color-contrast')?.nodes ?? []) {
        const data = node.any?.[0]?.data;
        if (!data || !HEX.test(data.fgColor ?? '') || !HEX.test(data.bgColor ?? '')) continue;
        const fg = data.fgColor.toLowerCase();
        const bg = data.bgColor.toLowerCase();
        const required = parseFloat(data.expectedContrastRatio) || 4.5;
        const key = `${fg}${bg}${required}`;
        let pair = this.pairs.get(key);
        if (!pair) this.pairs.set(key, (pair = { fg, bg, required, ratio: Math.floor(contrast(fg, bg) * 100) / 100, count: 0, pages: [], examples: [] }));
        pair.count++;
        if (!pair.pages.includes(page)) pair.pages.push(page);
        if (pair.examples.length < 5) pair.examples.push({ page, selector: node.target.flat().join(' '), html: node.html.slice(0, 200) });
      }
    }
    for (const node of axe.incomplete.find((r) => r.id === 'color-contrast')?.nodes ?? []) {
      if (this.review.length < 60) this.review.push({ page, selector: node.target.flat().join(' '), html: node.html.slice(0, 200) });
    }
  }

  result() {
    const pairs = [...this.pairs.values()].map((p) => {
      const ok = p.ratio >= p.required;
      const enhanced = p.required === 3 ? 4.5 : 7;
      const suggestion = ok ? null : nearestPassing(p.fg, p.bg, p.required);
      return { ...p, ok, level: p.ratio >= enhanced ? 'AAA' : ok ? 'AA' : null, suggestion: suggestion && { fg: suggestion, ratio: Math.floor(contrast(suggestion, p.bg) * 100) / 100 } };
    });
    pairs.sort((a, b) => Number(a.ok) - Number(b.ok) || a.ratio / a.required - b.ratio / b.required);
    return { pages: this.pages, pairs, failing: pairs.filter((p) => !p.ok).length, review: this.review };
  }
}

export const VISION = [
  { id: 'protanopia', name: 'Sem ver vermelho', type: 'protanopia' },
  { id: 'deuteranopia', name: 'Sem ver verde', type: 'deuteranopia' },
  { id: 'tritanopia', name: 'Sem ver azul', type: 'tritanopia' },
  { id: 'acromatopsia', name: 'Sem ver cores', type: 'achromatopsia' },
  { id: 'baixa-visao', name: 'Visão embaçada', type: 'blurredVision' },
];
export async function emulateVision(page, type) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: type ?? 'none' });
  return cdp;
}
