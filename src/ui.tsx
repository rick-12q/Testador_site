import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, Loader2, MoreHorizontal, X } from 'lucide-react';
import { CATEGORIES, SEVERITIES, SEVERITY, pathOf, plural, tone } from './lib';
import type { Cell, Folder, Page, Project, Scores, Severity } from './types';

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()}>
      <div className="dialog-body">
        <header><h2 id={id}>{title}</h2><button type="button" className="icon" aria-label="Fechar" onClick={() => ref.current?.close()}><X size={18} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export type Ask = { title: string; text: string; action: string; run: () => Promise<unknown> };
export function Confirm({ ask, onClose, onError }: { ask: Ask; onClose: () => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await ask.run(); } catch (e) { onError(e); } onClose(); };
  return (
    <Dialog title={ask.title} onClose={onClose}>
      <p>{ask.text}</p>
      <footer><button className="btn" onClick={onClose}>Manter</button><button className="btn danger" disabled={busy} onClick={go}>{ask.action}</button></footer>
    </Dialog>
  );
}

export function Menu({ label, children, trigger }: { label: string; children: ReactNode; trigger?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="menu" ref={ref} onBlur={(e) => e.relatedTarget && !ref.current?.contains(e.relatedTarget) && setOpen(false)}>
      <button type="button" className={trigger ? 'btn' : 'icon'} aria-label={trigger ? undefined : label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {trigger ? <>{trigger}<ChevronDown size={16} /></> : <MoreHorizontal size={18} />}
      </button>
      {open && <div className="menu-list" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

export const Score = ({ value }: { value?: number }) => (value === undefined ? <span className="score none" title="Não avaliado">–</span> : <span className={`score ${tone(value)}`}>{value}</span>);

/** Medidor em arco de 0 a 100. Preenche ao aparecer; o número é sempre o valor real. */
export function Gauge({ value, label, size = 'md' }: { value?: number; label: string; size?: 'md' | 'lg' }) {
  return (
    <div className={`gauge ${size} ${value === undefined ? 'none' : tone(value)}`}>
      <svg viewBox="0 0 100 86" aria-hidden="true">
        <path className="gauge-track" pathLength={100} d="M 17.5 75 A 42 42 0 1 1 82.5 75" />
        {value !== undefined && value > 0 && <path className="gauge-value" pathLength={100} style={{ ['--v' as string]: value }} d="M 17.5 75 A 42 42 0 1 1 82.5 75" />}
      </svg>
      <b>{value ?? '–'}</b>
      <span>{label}</span>
    </div>
  );
}

export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return <div className="segmented" role="group" aria-label={label}>{options.map(([id, text]) => <button type="button" key={id} aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>)}</div>;
}

export function ScoreBoard({ scores }: { scores: Partial<Record<'mobile' | 'desktop', Scores>> }) {
  const devices = (['mobile', 'desktop'] as const).filter((d) => scores[d]);
  const [device, setDevice] = useState<'mobile' | 'desktop'>(devices[0] ?? 'mobile');
  if (!devices.length) return <p className="muted">O Lighthouse não rodou neste teste, então não há notas. Os problemas abaixo vêm das outras verificações.</p>;
  return (
    <>
      <div className="section-head"><h2>Notas</h2>{devices.length > 1 && <Segmented label="Aparelho" value={device} onChange={setDevice} options={[['mobile', 'Celular'], ['desktop', 'Computador']]} />}</div>
      <div className="gauges" key={device}>{CATEGORIES.map(([k, l]) => <Gauge key={k} size="lg" label={l} value={scores[device]?.[k]} />)}</div>
    </>
  );
}

const NONE = 'sem problemas';
export function SeverityCounts({ severity }: { severity: Record<Severity, number> }) {
  const shown = SEVERITIES.filter((s) => severity?.[s]);
  if (!shown.length) return <span className="muted">{NONE}</span>;
  return <span className="counts">{shown.map((s) => <span key={s}><i className={`dot ${s}`} />{plural(severity[s], SEVERITY[s].one, SEVERITY[s].many)}</span>)}</span>;
}

type Tile = { url: string; path: string; state: Cell['state']; worst: Severity | null; count?: number };
export const tilesOf = (pages: Page[]): Tile[] => pages.map((p) => ({ url: p.url, path: p.path, state: p.ok ? 'done' : 'error', worst: p.worst, count: p.issueCount }));

/** O mapa do site: um quadro por página, agrupado por seção. Durante o teste ele se preenche ao vivo. */
export function SiteMap({ tiles, waiting = 0, onPick }: { tiles: Tile[]; waiting?: number; onPick?: (url: string) => void }) {
  const groups = new Map<string, Tile[]>();
  for (const t of tiles) {
    const parts = t.path.split(/[/?#]/).filter(Boolean);
    const key = parts.length > 1 ? '/' + parts[0] : '';
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  // Seção de uma página só não merece rótulo próprio: fica junto das páginas principais.
  for (const [k, list] of [...groups]) if (k && list.length === 1) { groups.set('', [...(groups.get('') ?? []), ...list]); groups.delete(k); }
  const label = (t: Tile) => `${t.path}: ${t.state === 'running' ? 'testando' : t.state === 'error' ? 'não abriu' : t.worst ? `${t.count === undefined ? 'tem problemas' : plural(t.count, 'problema', 'problemas')}, o pior é ${SEVERITY[t.worst].one}` : NONE}`;
  return (
    <div className="sitemap">
      {[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => (
        <div className="sitemap-group" key={key}>
          <span className="sitemap-label">{key || 'Páginas principais'}</span>
          <div className="tiles">
            {list.map((t) => {
              const cls = `tile ${t.state === 'running' ? 'running' : t.state === 'error' ? 'critical' : t.worst ?? 'clean'}`;
              const text = t.state === 'error' ? '!' : t.state === 'running' ? '' : t.count ?? '';
              return onPick ? <button key={t.url} type="button" className={cls} title={label(t)} aria-label={label(t)} onClick={() => onPick(t.url)}>{text}</button> : <span key={t.url} className={cls} title={label(t)}>{text}</span>;
            })}
          </div>
        </div>
      ))}
      {waiting > 0 && <div className="sitemap-group"><span className="sitemap-label">Encontradas, na fila</span><div className="tiles">{Array.from({ length: Math.min(waiting, 60) }, (_, i) => <span key={i} className="tile waiting" />)}{waiting > 60 && <span className="muted">e mais {waiting - 60}</span>}</div></div>}
    </div>
  );
}
export const MapLegend = () => <p className="legend">{SEVERITIES.map((s) => <span key={s}><i className={`dot ${s}`} />{SEVERITY[s].one}</span>)}<span><i className="dot clean" />{NONE}</span></p>;

export function ProjectForm({ project, folders, folderId, onSave, onClose }: { project?: Project; folders: Folder[]; folderId?: string; onSave: (v: { name: string; url: string; folderId: string | null }) => Promise<void>; onClose: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try { await onSave({ name: String(f.get('name')), url: String(f.get('url')), folderId: String(f.get('folder')) || null }); onClose(); } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <Dialog title={project ? 'Editar projeto' : 'Novo projeto'} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label>Endereço da página inicial<input name="url" required defaultValue={project?.url} placeholder="meusite.com.br" autoComplete="off" spellCheck={false} aria-describedby="form-error" /></label>
        <label>Nome<input name="name" defaultValue={project?.name} placeholder="Se ficar vazio, usa o domínio" maxLength={100} /></label>
        <label>Pasta<select name="folder" defaultValue={project?.folderId ?? folderId ?? ''}><option value="">Sem pasta</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <p id="form-error" role="alert" className="form-error">{error}</p>
        <footer><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy}>{project ? 'Salvar' : 'Criar projeto'}</button></footer>
      </form>
    </Dialog>
  );
}

export function NameForm({ title, initial = '', action, onSave, onClose }: { title: string; initial?: string; action: string; onSave: (name: string) => Promise<void>; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); await onSave(String(new FormData(e.currentTarget).get('name'))); onClose(); }}>
        <label>Nome<input name="name" required defaultValue={initial} maxLength={100} /></label>
        <footer><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn primary">{action}</button></footer>
      </form>
    </Dialog>
  );
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3>{children && <p>{children}</p>}</div>;
export const Busy = ({ children }: { children: ReactNode }) => <p className="busy" role="status"><Loader2 size={18} className="spin" />{children}</p>;
export const PagePath = ({ url }: { url: string }) => <code className="path">{pathOf(url)}</code>;
export const Go = ({ href, children }: { href: string; children: ReactNode }) => <a className="go" href={href}>{children}<ArrowRight size={16} aria-hidden="true" /></a>;
