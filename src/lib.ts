import type { Category, Severity } from './types';

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + path, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('O servidor local não respondeu. Confira se o terminal com o SiteAudit continua aberto.');
  }
  const json = res.headers.get('content-type')?.includes('application/json');
  if (!res.ok) {
    if (json) throw new Error((await res.json()).error ?? 'A operação falhou.');
    throw new Error('O servidor local não respondeu. Confira se o terminal com o SiteAudit continua aberto.');
  }
  return (json ? res.json() : res.blob()) as Promise<T>;
}

export const CATEGORIES: [Category, string][] = [['performance', 'Desempenho'], ['accessibility', 'Acessibilidade'], ['best-practices', 'Boas práticas'], ['seo', 'SEO']];
export const SEVERITIES: Severity[] = ['critical', 'serious', 'moderate', 'minor'];
export const SEVERITY: Record<Severity, { one: string; many: string }> = {
  critical: { one: 'crítico', many: 'críticos' }, serious: { one: 'grave', many: 'graves' }, moderate: { one: 'moderado', many: 'moderados' }, minor: { one: 'leve', many: 'leves' },
};
export const tone = (n: number) => (n >= 90 ? 'good' : n >= 50 ? 'warn' : 'bad');
export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
export const host = (url: string) => { try { const u = new URL(url); return u.host.replace(/^www\./, '') + (u.pathname === '/' ? '' : u.pathname); } catch { return url; } };
export const pathOf = (url: string) => { try { const u = new URL(url); return decodeURI(u.pathname + u.search + u.hash); } catch { return url; } };
export const dateTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const duration = (ms: number) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim(); };
const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
export function ago(iso: string) {
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (min > -1) return 'agora';
  if (min > -60) return relative.format(min, 'minute');
  if (min > -1440) return relative.format(Math.round(min / 60), 'hour');
  if (min > -43200) return relative.format(Math.round(min / 1440), 'day');
  return new Date(iso).toLocaleDateString('pt-BR');
}
export const file = (projectId: string, auditId: string, name: string) => `/reports/${projectId}/audits/${auditId}/${name}`;

export type Route = { view: 'home' | 'folder' | 'project' | 'audit' | 'simulator'; id: string; auditId: string; tab: string };
export function parseRoute(hash: string): Route {
  const [a, b = '', c, d = '', e = ''] = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const base = { id: b, auditId: '', tab: '' };
  if (a === 'pasta') return { ...base, view: 'folder' };
  if (a === 'projeto' && c === 'teste') return { view: 'audit', id: b, auditId: d, tab: e || 'resumo' };
  if (a === 'projeto' && c === 'telas') return { ...base, view: 'simulator' };
  if (a === 'projeto') return { ...base, view: 'project' };
  return { ...base, view: 'home', id: '' };
}
export const to = {
  home: () => '#/', folder: (id: string) => `#/pasta/${id}`, project: (id: string) => `#/projeto/${id}`,
  audit: (id: string, auditId: string, tab = 'resumo') => `#/projeto/${id}/teste/${auditId}/${tab}`, simulator: (id: string) => `#/projeto/${id}/telas`,
};

/** Mesma regra de server/lib/urls.js: mostra antes do teste até onde ele vai. */
export function previewScope(raw: string): { host: string; scope: string } | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    const first = u.pathname.split('/')[1];
    const scope = /\.(github|gitlab)\.io$/i.test(u.hostname) && first && !first.includes('.') ? `/${first}/` : u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1);
    return { host: u.host, scope };
  } catch { return null; }
}
