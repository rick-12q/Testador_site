import { useState, type FormEvent } from 'react';
import { ArrowUp, FolderInput, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { CATEGORIES, SEVERITIES, SEVERITY, ago, file, host, plural, previewScope, to } from '../lib';
import type { AuditSummary, Category, Folder, Job, Project, RunOptions } from '../types';
import { Empty, Gauge, Go, Menu, Score, Segmented } from '../ui';
import { Live } from './Live';

type Props = {
  projects: Project[]; folders: Folder[]; jobs: Job[]; folder?: Folder;
  onLaunch: (url: string, options: RunOptions, single?: boolean) => Promise<void>; onCancel: (id: string) => void;
  onNew: () => void; onEdit: (p: Project) => void; onDelete: (p: Project) => void; onMove: (p: Project, folderId: string | null) => void;
  onNewFolder: () => void; onRenameFolder: () => void; onDeleteFolder: () => void;
};
type Entry = { p: Project; a: AuditSummary };
const latestOf = (p: Project) => p.audits.find((a) => !a.partial) ?? p.audits[0];

function Launch({ onLaunch }: Pick<Props, 'onLaunch'>) {
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<'site' | 'page'>('site');
  const [wide, setWide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const target = previewScope(url);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return setError('Informe o endereço do site.');
    setBusy(true); setError('');
    try { await onLaunch(url, { wholeDomain: wide }, mode === 'page'); } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <form className="launch" onSubmit={submit} noValidate>
      <div className="launch-bar">
        <Search size={20} aria-hidden="true" />
        <input aria-label="Endereço do site" aria-invalid={Boolean(error)} aria-describedby="launch-hint" value={url} onChange={(e) => { setUrl(e.target.value); setError(''); }} placeholder="Cole o endereço de um site" inputMode="url" autoComplete="url" spellCheck={false} />
        <Segmented label="O que testar" value={mode} onChange={setMode} options={[['site', 'Site inteiro'], ['page', 'Só esta página']]} />
        <button className="launch-go" disabled={busy}>{busy ? 'Iniciando' : <>Testar<ArrowUp size={17} aria-hidden="true" /></>}</button>
      </div>
      <p id="launch-hint" className={error ? 'launch-hint bad' : 'launch-hint'} role={error ? 'alert' : undefined}>
        {error || (!target ? 'A ferramenta encontra as outras páginas sozinha.' : mode === 'page' ? 'Testa só este endereço.' : <span>Testa todas as páginas dentro de <b>{target.host}{wide ? '/' : target.scope}</b></span>)}
        {!error && target && mode === 'site' && target.scope !== '/' && <label><input type="checkbox" checked={wide} onChange={(e) => setWide(e.target.checked)} />Incluir o domínio todo</label>}
      </p>
    </form>
  );
}

/** Computador e celular com as telas reais do último teste. */
function Mockup({ p, a }: Entry) {
  return (
    <div className="mockup" aria-hidden="true">
      {a.cover && <div className="mock-screen"><img src={file(p.id, a.id, a.cover)} alt="" /></div>}
      {a.mobileCover && <div className="mock-phone"><img src={file(p.id, a.id, a.mobileCover)} alt="" /></div>}
    </div>
  );
}

function Compare({ entries }: { entries: Entry[] }) {
  const [category, setCategory] = useState<Category>('performance');
  const list = entries.filter((e) => e.a.scores[category] !== undefined).sort((x, y) => x.a.scores[category]! - y.a.scores[category]!).slice(0, 7);
  return (
    <section className="tile-block b-compare">
      <header><h2>Seus sites, lado a lado</h2></header>
      <Segmented label="Nota" value={category} onChange={setCategory} options={CATEGORIES} />
      {list.length ? <ul className="bars">{list.map(({ p, a }) => <li key={p.id}><a href={to.audit(p.id, a.id)}>{p.name}</a><span className="bar"><i style={{ width: `${a.scores[category]}%` }} /></span><Score value={a.scores[category]} /></li>)}</ul> : <p className="muted">Nenhum site tem esta nota ainda.</p>}
    </section>
  );
}

function Dashboard({ projects }: { projects: Project[] }) {
  const latest: Entry[] = projects.filter((p) => p.audits.length).map((p) => ({ p, a: latestOf(p) }));
  const recent: Entry[] = projects.flatMap((p) => p.audits.map((a) => ({ p, a }))).sort((x, y) => y.a.createdAt.localeCompare(x.a.createdAt));
  if (!recent.length) return null;
  const main = recent.find((r) => !r.a.partial) ?? recent[0];
  const open = SEVERITIES.map((s) => [s, latest.reduce((n, e) => n + (e.a.severity[s] ?? 0), 0)] as const);
  const total = open.reduce((n, [, v]) => n + v, 0);
  const fixed = recent.reduce((n, e) => n + (e.a.diff?.fixed ?? 0), 0);
  const attention = latest.flatMap(({ p, a }) => (a.top ?? []).map((t) => ({ p, a, t }))).sort((x, y) => SEVERITIES.indexOf(x.t.severity) - SEVERITIES.indexOf(y.t.severity)).slice(0, 4);
  const colors = latest.flatMap(({ p, a }) => (a.contrast?.worst ?? []).map((c) => ({ p, a, c }))).sort((x, y) => x.c.ratio - y.c.ratio);
  const failing = latest.reduce((n, e) => n + (e.a.contrast?.failing ?? 0), 0);
  const measured = latest.some((e) => e.a.contrast);
  return (
    <div className="bento">
      <section className="tile-block b-main">
        <div className="b-main-text">
          <p>Último teste, {ago(main.a.createdAt)}</p>
          <h2><a href={to.audit(main.p.id, main.a.id)}>{main.p.name}</a></h2>
          <p>{plural(main.a.pageCount, 'página', 'páginas')}, {plural(main.a.issueCount, 'problema', 'problemas')}</p>
        </div>
        <Mockup {...main} />
        <div className="gauges">{CATEGORIES.map(([k, l]) => <Gauge key={k} label={l} value={main.a.scores[k]} />)}</div>
      </section>

      <section className="tile-block b-open">
        <header><h2>Problemas abertos</h2></header>
        <p className="big">{total.toLocaleString('pt-BR')}</p>
        {total > 0 && <div className="stack-bar" aria-hidden="true">{open.filter(([, v]) => v).map(([s, v]) => <i key={s} className={s} style={{ flexGrow: v }} />)}</div>}
        <ul className="stack-legend">{open.filter(([, v]) => v).map(([s, v]) => <li key={s}><i className={`dot ${s}`} />{plural(v, SEVERITY[s].one, SEVERITY[s].many)}</li>)}</ul>
        {fixed > 0 && <p className="good">{plural(fixed, 'já corrigido', 'já corrigidos')}</p>}
      </section>

      <section className="tile-block b-colors">
        <header><h2>Cores e contraste</h2></header>
        {!measured ? <p className="muted">Teste um site de novo para medir as cores.</p> : failing === 0 ? <p>Todos os textos passam no contraste mínimo.</p> : <>
          <p>{plural(failing, 'combinação difícil', 'combinações difíceis')} de ler</p>
          <ul className="swatches">{colors.slice(0, 4).map(({ p, a, c }, i) => <li key={i}><a href={to.audit(p.id, a.id, 'cores')} style={{ background: c.bg, color: c.fg }} aria-label={`${p.name}: texto ${c.fg} sobre ${c.bg}, contraste ${c.ratio}`}><b>Aa</b><small>{c.ratio.toLocaleString('pt-BR')}</small></a></li>)}</ul>
        </>}
      </section>

      <section className="tile-block b-recent">
        <header><h2>Últimos testes</h2></header>
        <ul className="recent">{recent.slice(0, 5).map(({ p, a }) => (
          <li key={a.id}><a href={to.audit(p.id, a.id)}>
            <span className="thumb">{a.cover && <img src={file(p.id, a.id, a.cover)} alt="" loading="lazy" />}</span>
            <span className="recent-text"><b>{p.name}</b><small>{ago(a.createdAt)}, {a.partial ? 'página avulsa' : plural(a.pageCount, 'página', 'páginas')}</small></span>
            <span className="recent-scores">{CATEGORIES.map(([k, l]) => <span key={k} title={l}><Score value={a.scores[k]} /></span>)}</span>
          </a></li>))}</ul>
      </section>

      {latest.length > 1 ? <Compare entries={latest} /> : (
        <section className="tile-block b-compare">
          <header><h2>Comece por estes</h2></header>
          <ul className="attention">{attention.map(({ p, a, t }) => <li key={p.id + t.id}><a href={to.audit(p.id, a.id, 'problemas')}><i className={`dot ${t.severity}`} />{t.title}</a></li>)}</ul>
          {!attention.length && <p className="muted">Nada pendente.</p>}
        </section>
      )}
    </div>
  );
}

function FolderTile({ folder, projects }: { folder: Folder; projects: Project[] }) {
  const covers = projects.map((p) => ({ p, a: p.audits.find((x) => x.cover) })).filter((x) => x.a).slice(0, 3);
  return (
    <li><a className="folder" href={to.folder(folder.id)}>
      <span className="folder-art" aria-hidden="true">
        {covers.map(({ p, a }) => <img key={p.id} src={file(p.id, a!.id, a!.cover!)} alt="" loading="lazy" />)}
        <span className="folder-front" />
      </span>
      <b>{folder.name}</b><small>{plural(projects.length, 'site', 'sites')}</small>
    </a></li>
  );
}

function Card({ p, folders, running, onEdit, onDelete, onMove }: { p: Project; folders: Folder[]; running: boolean } & Pick<Props, 'onEdit' | 'onDelete' | 'onMove'>) {
  const last = latestOf(p);
  return (
    <li className="card">
      <a href={to.project(p.id)} className="card-cover" tabIndex={-1} aria-hidden="true" style={{ viewTransitionName: `capa-${p.id}` }}>
        {last?.cover ? <img src={file(p.id, last.id, last.cover)} alt="" loading="lazy" /> : <span>{running ? 'Testando' : 'Ainda sem teste'}</span>}
      </a>
      <div className="card-text">
        <h3><a href={to.project(p.id)}>{p.name}</a></h3>
        <p>{host(p.url)}</p>
      </div>
      <Menu label={`Opções de ${p.name}`}>
        <button onClick={() => onEdit(p)}><Pencil size={16} />Editar</button>
        {[{ id: null as string | null, name: 'Sem pasta' }, ...folders].filter((f) => f.id !== p.folderId).map((f) => <button key={f.id ?? 'x'} onClick={() => onMove(p, f.id)}><FolderInput size={16} />Mover para {f.name}</button>)}
        <button className="danger" onClick={() => onDelete(p)}><Trash2 size={16} />Excluir</button>
      </Menu>
    </li>
  );
}

export function Home(props: Props) {
  const { projects, folders, jobs, folder, onCancel } = props;
  const [query, setQuery] = useState('');
  const scope = folder ? projects.filter((p) => p.folderId === folder.id) : projects;
  const shown = scope.filter((p) => `${p.name} ${p.url}`.toLowerCase().includes(query.trim().toLowerCase()));
  const running = jobs.filter((j) => scope.some((p) => p.id === j.projectId));
  return (
    <>
      <header className="page-head">
        <div><h1>{folder?.name ?? 'Painel'}</h1>{folder && <p>{plural(scope.length, 'site', 'sites')}</p>}</div>
        {folder && <div className="actions"><button className="btn primary" onClick={props.onNew}><Plus size={16} />Novo projeto</button><Menu label="Opções da pasta"><button onClick={props.onRenameFolder}><Pencil size={16} />Renomear pasta</button><button className="danger" onClick={props.onDeleteFolder}><Trash2 size={16} />Excluir pasta</button></Menu></div>}
      </header>
      {!folder && <Launch onLaunch={props.onLaunch} />}
      {running.map((j) => <Live key={j.id} job={j} linked onCancel={() => onCancel(j.id)} />)}
      <Dashboard projects={scope} />

      {!folder && (folders.length > 0 || projects.length > 0) && (
        <section>
          <div className="section-head"><h2>Pastas</h2><button className="btn" onClick={props.onNewFolder}><Plus size={16} />Nova pasta</button></div>
          {folders.length ? <ul className="folders">{folders.map((f) => <FolderTile key={f.id} folder={f} projects={projects.filter((p) => p.folderId === f.id)} />)}</ul> : <p className="muted">Crie pastas para separar clientes, estudos ou sites próprios.</p>}
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>{folder ? 'Projetos' : 'Todos os projetos'}</h2>
          {scope.length > 3 && <label className="search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Buscar projeto" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}
          {!folder && <button className="btn" onClick={props.onNew}><Plus size={16} />Novo projeto</button>}
        </div>
        {shown.length ? <ul className="cards">{shown.map((p) => <Card key={p.id} p={p} folders={folders} running={jobs.some((j) => j.projectId === p.id)} onEdit={props.onEdit} onDelete={props.onDelete} onMove={props.onMove} />)}</ul>
          : scope.length ? <Empty title={`Nada encontrado para "${query}"`} />
          : <Empty title={folder ? 'Esta pasta está vazia' : 'Teste o primeiro site'}>{folder ? <>Crie um projeto aqui ou mova um existente pelo menu do cartão. <Go href={to.home()}>Ver todos</Go></> : 'Cole o endereço acima. O teste cria o projeto e guarda o histórico, as telas e os relatórios.'}</Empty>}
      </section>
    </>
  );
}
