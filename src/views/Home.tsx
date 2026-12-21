import { useState, type FormEvent } from 'react';
import { FolderInput, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { CATEGORIES, ago, file, host, plural, to } from '../lib';
import type { Config, Folder, Job, Project, RunOptions } from '../types';
import { Depth, Empty, Go, Menu, Score, SeverityCounts } from '../ui';
import { Live } from './Live';

type Props = {
  projects: Project[]; folders: Folder[]; jobs: Job[]; config: Config | null; folder?: Folder;
  onLaunch: (url: string, options: RunOptions, folderId?: string) => Promise<void>; onCancel: (id: string) => void;
  onNew: () => void; onEdit: (p: Project) => void; onDelete: (p: Project) => void; onMove: (p: Project, folderId: string | null) => void;
  onRenameFolder: () => void; onDeleteFolder: () => void;
};

function Launch({ config, folder, onLaunch }: Pick<Props, 'config' | 'folder' | 'onLaunch'>) {
  const [url, setUrl] = useState('');
  const [options, setOptions] = useState<RunOptions>({ preset: 'completo' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return setError('Informe o endereço do site.');
    setBusy(true); setError('');
    try { await onLaunch(url, options, folder?.id); } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <form className="launch" onSubmit={submit} noValidate>
      <h1>Qual site vamos testar?</h1>
      <p>Informe a página inicial. As outras páginas são encontradas pelos links e pelo sitemap.</p>
      <div className="launch-field">
        <input aria-label="Endereço do site" aria-invalid={Boolean(error)} aria-describedby="launch-error" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="meusite.com.br" inputMode="url" autoComplete="url" spellCheck={false} />
        <button disabled={busy}>{busy ? 'Iniciando' : 'Testar site'}</button>
      </div>
      <p id="launch-error" role="alert" className="launch-error">{error}</p>
      <Depth config={config} value={options} onChange={setOptions} />
    </form>
  );
}

function Card({ p, folders, running, onEdit, onDelete, onMove }: { p: Project; folders: Folder[]; running: boolean } & Pick<Props, 'onEdit' | 'onDelete' | 'onMove'>) {
  const last = p.audits.find((a) => !a.partial) ?? p.audits[0];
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
      {last && <dl className="card-scores">{CATEGORIES.map(([k, label]) => <div key={k}><dt>{label}</dt><dd><Score value={last.scores[k]} /></dd></div>)}</dl>}
    </li>
  );
}

export function Home(props: Props) {
  const { projects, folders, jobs, config, folder, onCancel } = props;
  const [query, setQuery] = useState('');
  const scope = folder ? projects.filter((p) => p.folderId === folder.id) : projects;
  const shown = scope.filter((p) => `${p.name} ${p.url}`.toLowerCase().includes(query.trim().toLowerCase()));
  const recent = scope.flatMap((p) => p.audits.map((a) => ({ p, a }))).sort((x, y) => y.a.createdAt.localeCompare(x.a.createdAt)).slice(0, 6);
  const running = jobs.filter((j) => scope.some((p) => p.id === j.projectId));

  return (
    <>
      {folder ? (
        <header className="page-head"><div><h1>{folder.name}</h1><p>{plural(scope.length, 'projeto', 'projetos')}</p></div>
          <div className="actions"><button className="btn primary" onClick={props.onNew}><Plus size={16} />Novo projeto</button><Menu label="Opções da pasta"><button onClick={props.onRenameFolder}><Pencil size={16} />Renomear pasta</button><button className="danger" onClick={props.onDeleteFolder}><Trash2 size={16} />Excluir pasta</button></Menu></div>
        </header>
      ) : <Launch config={config} onLaunch={props.onLaunch} />}

      {running.map((j) => <Live key={j.id} job={j} linked onCancel={() => onCancel(j.id)} />)}

      {recent.length > 0 && (
        <section>
          <h2>Últimos testes</h2>
          <div className="scroll"><table className="table">
            <thead><tr><th scope="col">Site</th><th scope="col">Quando</th><th scope="col">Páginas</th>{CATEGORIES.map(([k, l]) => <th scope="col" key={k}>{l}</th>)}<th scope="col">Problemas</th><td /></tr></thead>
            <tbody>{recent.map(({ p, a }) => (
              <tr key={a.id}>
                <th scope="row"><a href={to.audit(p.id, a.id)}>{p.name}</a></th><td className="nowrap">{ago(a.createdAt)}</td><td>{a.pageCount}</td>
                {CATEGORIES.map(([k]) => <td key={k}><Score value={a.scores[k]} /></td>)}
                <td><SeverityCounts severity={a.severity} /></td><td><Go href={to.audit(p.id, a.id)}>Ver</Go></td>
              </tr>))}</tbody>
          </table></div>
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>Projetos</h2>
          {scope.length > 3 && <label className="search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Buscar projeto" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}
          {!folder && <button className="btn" onClick={props.onNew}><Plus size={16} />Novo projeto</button>}
        </div>
        {shown.length ? <ul className="cards">{shown.map((p) => <Card key={p.id} p={p} folders={folders} running={jobs.some((j) => j.projectId === p.id)} onEdit={props.onEdit} onDelete={props.onDelete} onMove={props.onMove} />)}</ul>
          : scope.length ? <Empty title={`Nada encontrado para "${query}"`} />
          : <Empty title={folder ? 'Esta pasta está vazia' : 'Nenhum projeto ainda'}>{folder ? 'Crie um projeto aqui ou mova um existente pelo menu do cartão.' : 'O primeiro teste cria o projeto e guarda o histórico, as telas e os relatórios.'}</Empty>}
      </section>
    </>
  );
}
