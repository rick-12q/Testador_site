import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Folder as FolderIcon, FolderPlus, LayoutGrid, Moon, Power, Sun, X } from 'lucide-react';
import { api, parseRoute, to } from './lib';
import type { Config, Folder, Job, Project, RunOptions } from './types';
import { Busy, Confirm, Empty, NameForm, ProjectForm, type Ask } from './ui';
import { AuditView } from './views/AuditView';
import { Home } from './views/Home';
import { ProjectView } from './views/ProjectView';
import { Simulator } from './views/Simulator';

type Form = { kind: 'project'; project?: Project } | { kind: 'folder'; folder?: Folder } | null;

function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    let current = parseRoute(location.hash);
    const change = () => {
      const next = parseRoute(location.hash);
      const samePlace = next.view === current.view && next.id === current.id && next.auditId === current.auditId;
      current = next;
      const apply = () => {
        flushSync(() => setRoute(next));
        if (!samePlace) { window.scrollTo(0, 0); document.getElementById('conteudo')?.focus({ preventScroll: true }); }
      };
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      // Trocar de aba deve ser instantâneo; trocar de tela leva a capa do projeto junto.
      if (samePlace || calm || !document.startViewTransition) apply();
      else document.startViewTransition(apply);
    };
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  return route;
}

function ThemeButton() {
  const dark = () => (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  const [isDark, setDark] = useState(dark);
  const flip = () => { const next = isDark ? 'light' : 'dark'; document.documentElement.dataset.theme = next; try { localStorage.setItem('tema', next); } catch { /* sem armazenamento, vale até recarregar */ } setDark(!isDark); };
  return <button className="side-link" onClick={flip}>{isDark ? <Sun size={18} /> : <Moon size={18} />}<span>{isDark ? 'Tema claro' : 'Tema escuro'}</span></button>;
}

export default function App() {
  const route = useRoute();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [config, setConfig] = useState<Config | null>(null);
  const [ended, setEnded] = useState(false);
  const [offline, setOffline] = useState('');
  const [form, setForm] = useState<Form>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean; key: number } | null>(null);
  const streams = useRef(new Map<string, EventSource>());

  const toast = useCallback((text: string, bad = false) => setNote({ text, bad, key: Date.now() }), []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), note.bad ? 9000 : 4000); return () => clearTimeout(t); }, [note]);
  const fail = useCallback((e: unknown) => toast((e as Error).message, true), [toast]);

  const refresh = useCallback(async () => {
    try {
      const [p, f] = await Promise.all([api<Project[]>('/projects'), api<Folder[]>('/folders')]);
      setProjects(p); setFolders(f); setOffline('');
    } catch (e) { setOffline((e as Error).message); }
  }, []);

  const follow = useCallback((job: Job) => {
    setJobs((list) => [...list.filter((j) => j.id !== job.id), job]);
    if (streams.current.has(job.id)) return;
    const stream = new EventSource(`/api/jobs/${job.id}/events`);
    streams.current.set(job.id, stream);
    const end = () => { stream.close(); streams.current.delete(job.id); setJobs((list) => list.filter((j) => j.id !== job.id)); };
    stream.onmessage = async (e) => {
      const next: Job = JSON.parse(e.data);
      if (next.status === 'queued' || next.status === 'running') return setJobs((list) => list.map((j) => (j.id === next.id ? next : j)));
      stream.close();
      await refresh();
      end();
      if (next.status === 'error') toast(`${next.projectName}: ${next.error}`, true);
      if (next.status === 'canceled') toast('Teste cancelado.');
      if (next.status === 'done') {
        const here = parseRoute(location.hash);
        if (here.id === next.projectId && here.view === 'project') location.hash = to.audit(next.projectId, next.id);
        else toast(`O teste de ${next.projectName} terminou.`);
      }
    };
    // CLOSED = o servidor recusou (reiniciou e perdeu o teste); nos outros casos o navegador reconecta sozinho.
    stream.onerror = () => { if (stream.readyState === EventSource.CLOSED) { end(); toast('O servidor reiniciou e o teste foi interrompido.', true); } };
  }, [refresh, toast]);

  const load = useCallback(() => {
    refresh();
    api<Config>('/config').then(setConfig, () => {});
    api<Job[]>('/jobs').then((list) => list.forEach(follow), () => {});
  }, [refresh, follow]);
  useEffect(() => { load(); const all = streams.current; return () => { all.forEach((s) => s.close()); all.clear(); }; }, [load]);
  useEffect(() => { if (!offline || ended) return; const t = setInterval(load, 3000); return () => clearInterval(t); }, [offline, ended, load]);

  const run = async (projectId: string, options: RunOptions) => {
    try { follow(await api<Job>(`/projects/${projectId}/audits`, 'POST', options)); location.hash = to.project(projectId); } catch (e) { fail(e); }
  };
  const launch = async (url: string, options: RunOptions, single?: boolean) => {
    const created = await api<Project>('/projects', 'POST', { url });
    // Mesmo endereço já cadastrado: continua no projeto existente para manter o histórico junto.
    const existing = projects?.find((p) => p.url === created.url);
    if (existing) await api(`/projects/${created.id}`, 'DELETE');
    await refresh();
    await run((existing ?? created).id, single ? { onlyUrls: [created.url] } : options);
  };
  const cancel = (id: string) => api(`/jobs/${id}/cancel`, 'POST', {}).catch(fail);
  const removeProject = (p: Project) => setAsk({ title: `Excluir ${p.name}?`, text: `O projeto, ${p.audits.length === 1 ? 'o teste' : `os ${p.audits.length} testes`}, as telas e os relatórios serão apagados deste computador. Não dá para desfazer.`, action: 'Excluir projeto', run: async () => { await api(`/projects/${p.id}`, 'DELETE'); if (route.id === p.id) location.hash = to.home(); await refresh(); } });

  const shutdown = () => setAsk({ title: 'Encerrar o SiteAudit?', text: jobs.length ? 'O teste em andamento será cancelado. Seus projetos continuam salvos.' : 'O programa para de rodar neste computador. Seus projetos continuam salvos.', action: 'Encerrar', run: async () => { await api('/shutdown', 'POST', {}); streams.current.forEach((s) => s.close()); setEnded(true); } });

  const project = projects?.find((p) => p.id === route.id);
  const folder = route.view === 'folder' ? folders.find((f) => f.id === route.id) : undefined;
  const job = jobs.find((j) => j.projectId === route.id);
  const place = { audit: 'Teste de ', simulator: 'Telas de ' }[route.view as string] ?? '';
  const title = folder?.name ?? (project && place + project.name);
  useEffect(() => { document.title = title ? `${title} | SiteAudit Studio` : 'SiteAudit Studio'; }, [title]);

  const view = () => {
    if (offline && !projects) return <Empty title="Servidor local desligado">{offline}</Empty>;
    if (!projects) return <Busy>Carregando projetos</Busy>;
    if (route.view === 'home' || folder) return (
      <Home key={folder?.id ?? 'home'} projects={projects} folders={folders} jobs={jobs} folder={folder} onLaunch={launch} onCancel={cancel} onNew={() => setForm({ kind: 'project' })} onEdit={(p) => setForm({ kind: 'project', project: p })} onDelete={removeProject}
        onMove={(p, folderId) => api(`/projects/${p.id}`, 'PATCH', { folderId }).then(refresh).catch(fail)} onNewFolder={() => setForm({ kind: 'folder' })} onRenameFolder={() => setForm({ kind: 'folder', folder })}
        onDeleteFolder={() => folder && setAsk({ title: `Excluir a pasta ${folder.name}?`, text: 'Os projetos dela não são apagados: ficam sem pasta.', action: 'Excluir pasta', run: async () => { await api(`/folders/${folder.id}`, 'DELETE'); location.hash = to.home(); await refresh(); } })} />
    );
    if (!project) return <Empty title="Não encontrado"><a href={to.home()}>Voltar ao início</a></Empty>;
    if (route.view === 'audit') return <AuditView projectId={project.id} auditId={route.auditId} tab={route.tab} running={Boolean(job)} onRun={(o) => run(project.id, o)} toast={toast} />;
    if (route.view === 'simulator') return <Simulator project={project} config={config} toast={toast} />;
    return <ProjectView project={project} job={job} onRun={(o) => run(project.id, o)} onCancel={cancel} onEdit={() => setForm({ kind: 'project', project })} onDelete={() => removeProject(project)}
      onDeleteAudit={(a) => setAsk({ title: 'Excluir este teste?', text: 'As telas e o relatório dele serão apagados. Os outros testes do projeto continuam.', action: 'Excluir teste', run: async () => { await api(`/projects/${project.id}/audits/${a.id}`, 'DELETE'); await refresh(); } })} />;
  };

  if (ended) return <main className="ended"><h1>SiteAudit encerrado</h1><p>Você já pode fechar esta aba. Para voltar, abra o <b>iniciar.bat</b>.</p></main>;
  return (
    <div className="shell">
      <a className="skip" href="#conteudo" onClick={(e) => { e.preventDefault(); document.getElementById('conteudo')?.focus(); }}>Ir para o conteúdo</a>
      <aside className="side">
        <a className="brand" href={to.home()}><img src="/icon.svg" alt="" width="30" height="30" />SiteAudit</a>
        <nav aria-label="Principal">
          <a className="side-link" href={to.home()} aria-current={route.view === 'home' ? 'page' : undefined}><LayoutGrid size={18} /><span>Painel</span><small>{projects?.length ?? ''}</small></a>
          {folders.map((f) => <a key={f.id} className="side-link" href={to.folder(f.id)} aria-current={folder?.id === f.id || project?.folderId === f.id ? 'page' : undefined}><FolderIcon size={18} /><span>{f.name}</span><small>{projects?.filter((p) => p.folderId === f.id).length}</small></a>)}
          <button className="side-link quiet" onClick={() => setForm({ kind: 'folder' })}><FolderPlus size={18} /><span>Nova pasta</span></button>
        </nav>
        <div className="side-end"><ThemeButton /><button className="side-link" onClick={shutdown}><Power size={18} /><span>Encerrar</span></button>{config && <small className="version">Versão {config.version}</small>}</div>
      </aside>
      <main id="conteudo" tabIndex={-1}>
        {offline && projects && <p className="offline" role="alert">{offline}</p>}
        {view()}
      </main>
      {form?.kind === 'project' && <ProjectForm project={form.project} folders={folders} folderId={folder?.id} onClose={() => setForm(null)} onSave={async (v) => { const saved = await api<Project>(form.project ? `/projects/${form.project.id}` : '/projects', form.project ? 'PATCH' : 'POST', v); await refresh(); if (!form.project) location.hash = to.project(saved.id); }} />}
      {form?.kind === 'folder' && <NameForm title={form.folder ? 'Renomear pasta' : 'Nova pasta'} initial={form.folder?.name} action={form.folder ? 'Salvar' : 'Criar pasta'} onClose={() => setForm(null)} onSave={async (name) => { try { const f = await api<Folder>(form.folder ? `/folders/${form.folder.id}` : '/folders', form.folder ? 'PATCH' : 'POST', { name }); await refresh(); if (!form.folder) location.hash = to.folder(f.id); } catch (e) { fail(e); } }} />}
      {ask && <Confirm ask={ask} onClose={() => setAsk(null)} onError={fail} />}
      <div className="toasts" role="status">{note && <div key={note.key} className={note.bad ? 'toast bad' : 'toast'}>{note.text}<button className="icon" aria-label="Fechar aviso" onClick={() => setNote(null)}><X size={16} /></button></div>}</div>
    </div>
  );
}
