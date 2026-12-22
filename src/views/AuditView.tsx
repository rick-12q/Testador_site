import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, RotateCw, Search, TriangleAlert } from 'lucide-react';
import { CATEGORIES, SEVERITIES, SEVERITY, api, dateTime, duration, file, pathOf, plural, to } from '../lib';
import type { Audit, Issue, Page, RunOptions, Severity } from '../types';
import { Colors } from './Colors';
import { Busy, Dialog, Empty, MapLegend, Menu, PagePath, Score, ScoreBoard, SeverityCounts, SiteMap, tilesOf } from '../ui';

type Props = { projectId: string; auditId: string; tab: string; running: boolean; onRun: (o: RunOptions) => Promise<void>; toast: (text: string, bad?: boolean) => void };
const TABS: [string, string][] = [['resumo', 'Resumo'], ['problemas', 'Problemas'], ['paginas', 'Páginas'], ['cores', 'Cores'], ['telas', 'Telas'], ['seguranca', 'Segurança']];

function PromptDialog({ audit, ids, onClose, toast }: { audit: Audit; ids: string[]; onClose: () => void; toast: Props['toast'] }) {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { api<{ prompt: string }>(`/projects/${audit.projectId}/audits/${audit.id}/prompt`, 'POST', { issues: ids }).then((r) => setText(r.prompt), (e) => { toast(e.message, true); onClose(); }); }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { toast('O navegador bloqueou a cópia. Selecione o texto e use Ctrl+C.', true); }
  };
  return (
    <Dialog wide title={ids.length === 1 ? 'Prompt de correção' : `Prompt para ${ids.length} problemas`} onClose={onClose}>
      <p className="muted">Cole na IA que edita o código do site. O texto limita a correção ao que foi observado. Você pode ajustar antes de copiar.</p>
      <textarea aria-label="Texto do prompt" value={text} onChange={(e) => { setText(e.target.value); setCopied(false); }} placeholder="Montando o prompt" />
      <footer><button className="btn" onClick={onClose}>Fechar</button><button className="btn primary" disabled={!text} onClick={copy}>{copied ? <><Check size={16} />Copiado</> : <><Copy size={16} />Copiar prompt</>}</button></footer>
    </Dialog>
  );
}

function IssueRow({ issue, fresh, checked, onCheck, onPrompt }: { issue: Issue; fresh: boolean; checked: boolean; onCheck: (v: boolean) => void; onPrompt: () => void }) {
  return (
    <li className="issue">
      <input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Selecionar: ${issue.title}`} />
      <details>
        <summary>
          <span className="issue-title"><i className={`dot ${issue.severity}`} /><span><b>{issue.title}</b><small>{issue.category}, {SEVERITY[issue.severity].one}. {issue.pages.length ? plural(issue.pages.length, 'página', 'páginas') : 'Site inteiro'}{fresh ? '. Novo neste teste' : ''}</small></span></span>
        </summary>
        <div className="issue-body">
          <p>{issue.description}</p>
          {issue.fix && <p><b>Como resolver:</b> {issue.fix}</p>}
          {issue.evidence.length > 0 && <ul className="evidence">{issue.evidence.slice(0, 12).map((e, i) => (
            <li key={i}>{e.page && <a href={e.page} target="_blank" rel="noreferrer">{pathOf(e.page)}</a>}{e.detail && <span>{e.detail}</span>}{e.selector && <code>{e.selector}</code>}{e.html && <code className="html">{e.html}</code>}</li>))}
            {issue.count > Math.min(12, issue.evidence.length) && <li className="muted">{issue.count} ocorrências no total</li>}</ul>}
          {issue.pages.length > 1 && <p className="chips">{issue.pages.slice(0, 30).map((p) => <PagePath key={p} url={p} />)}</p>}
          {issue.helpUrl && <p><a href={issue.helpUrl} target="_blank" rel="noreferrer">Entender a regra <ExternalLink size={14} aria-hidden="true" /></a></p>}
        </div>
      </details>
      <button className="btn small" onClick={onPrompt}><Copy size={15} />Gerar prompt</button>
    </li>
  );
}

function Issues({ audit, page, setPage, ask }: { audit: Audit; page: string; setPage: (p: string) => void; ask: (ids: string[]) => void }) {
  const [severity, setSeverity] = useState<Severity | ''>('');
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const categories = [...new Set(audit.issues.map((i) => i.category))].sort();
  const list = audit.issues.filter((i) => (!severity || i.severity === severity) && (!category || i.category === category) && (!page || i.pages.includes(page)) && `${i.title} ${i.description}`.toLowerCase().includes(query.toLowerCase()));
  const chosen = list.filter((i) => picked.has(i.id));
  const all = list.length > 0 && chosen.length === list.length;
  const fresh = new Set(audit.diff?.fresh);
  if (!audit.issues.length) return <Empty title="Nenhum problema encontrado">As verificações automáticas passaram em todas as páginas testadas.</Empty>;
  return (
    <>
      <div className="filters">
        <div className="segments" role="group" aria-label="Gravidade">
          <button aria-pressed={!severity} onClick={() => setSeverity('')}>Todos <span>{audit.issues.length}</span></button>
          {SEVERITIES.filter((s) => audit.severity[s]).map((s) => <button key={s} aria-pressed={severity === s} onClick={() => setSeverity(severity === s ? '' : s)}><i className={`dot ${s}`} />{SEVERITY[s].many} <span>{audit.severity[s]}</span></button>)}
        </div>
        <select aria-label="Categoria" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Todas as categorias</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Página" value={page} onChange={(e) => setPage(e.target.value)}><option value="">Todas as páginas</option>{audit.pages.map((p) => <option key={p.url} value={p.url}>{p.path}</option>)}</select>
        <label className="search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Buscar problema" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      </div>
      <div className="pickbar">
        <label><input type="checkbox" checked={all} disabled={!list.length} onChange={() => setPicked(all ? new Set() : new Set(list.map((i) => i.id)))} />{chosen.length ? plural(chosen.length, 'selecionado', 'selecionados') : `Selecionar ${list.length === audit.issues.length ? 'todos' : `os ${list.length} filtrados`}`}</label>
        <button className="btn primary" disabled={!chosen.length} onClick={() => ask(chosen.map((i) => i.id))}><Copy size={16} />Gerar prompt único</button>
      </div>
      {list.length ? <ul className="issues">{list.map((i) => <IssueRow key={i.id} issue={i} fresh={fresh.has(i.id)} checked={picked.has(i.id)} onPrompt={() => ask([i.id])} onCheck={(v) => setPicked((old) => { const next = new Set(old); if (v) next.add(i.id); else next.delete(i.id); return next; })} />)}</ul> : <Empty title="Nenhum problema com esses filtros" />}
    </>
  );
}

function PageDetail({ page, onIssues, onShots, onRetest, running }: { page: Page; onIssues: () => void; onShots: () => void; onRetest: () => void; running: boolean }) {
  const runs = (['mobile', 'desktop'] as const).filter((d) => page.lighthouse[d]);
  const metrics = Object.entries(page.lighthouse[runs[0]]?.metrics ?? {});
  return (
    <div className="page-detail">
      <div className="actions">
        <button className="btn small" onClick={onIssues}>Ver problemas</button>
        {page.screenshots.length > 0 && <button className="btn small" onClick={onShots}>Ver telas</button>}
        <button className="btn small" disabled={running} onClick={onRetest}><RotateCw size={15} />Retestar só esta</button>
        <a className="btn small" href={page.url} target="_blank" rel="noreferrer"><ExternalLink size={15} />Abrir página</a>
      </div>
      {page.error && <p className="bad">{page.error}</p>}
      <p className="muted">{[page.title && `Título: ${page.title}`, page.loadMs && `Abriu em ${(page.loadMs / 1000).toFixed(1).replace('.', ',')} s`, page.requests && `${page.requests} arquivos carregados`, page.words && `${page.words} palavras`].filter(Boolean).join('. ')}</p>
      {metrics.length > 0 && <table className="table compact"><thead><tr><th scope="col">Velocidade</th>{runs.map((d) => <th scope="col" key={d}>{d === 'mobile' ? 'Celular' : 'Computador'}</th>)}</tr></thead><tbody>{metrics.map(([k, m]) => <tr key={k}><th scope="row">{m.title}</th>{runs.map((d) => { const v = page.lighthouse[d]?.metrics?.[k]; return <td key={d} className={v ? (v.score >= 0.9 ? 'good' : v.score >= 0.5 ? 'warn' : 'bad') : ''}>{v?.display ?? '–'}</td>; })}</tr>)}</tbody></table>}
    </div>
  );
}

function Pages({ audit, open, setOpen, go, running, onRun }: { audit: Audit; open: string; setOpen: (u: string) => void; go: (tab: string, page: string) => void; running: boolean; onRun: Props['onRun'] }) {
  const { crawl } = audit;
  const scored = audit.pages.filter((p) => p.lighthouse.mobile?.scores || p.lighthouse.desktop?.scores).length;
  return (
    <>
      <p className="lead">{audit.options.onlyUrls ? `Teste de ${plural(audit.pages.length, 'página escolhida', 'páginas escolhidas')}.` : crawl.complete ? `Todas as ${crawl.found} páginas encontradas foram testadas.` : `${plural(crawl.tested, 'página testada', 'páginas testadas')} de ${crawl.found} encontradas. As demais estão no fim da lista.`}{crawl.scope && crawl.scope !== '/' ? ` O teste ficou dentro de ${crawl.scope}.` : ''}{crawl.sitemapCount ? ` O sitemap lista ${crawl.sitemapCount}.` : ''}</p>
      {scored < audit.pages.length && scored > 0 && <p className="muted">O Lighthouse, que dá as notas e é demorado, avaliou {plural(scored, 'página', 'páginas')}: uma de cada tipo. As outras passaram por todos os demais testes. Para ter a nota de uma delas, abra a página e use "Retestar só esta".</p>}
      <div className="scroll"><table className="table pages">
        <thead><tr><th scope="col">Página</th><th scope="col">Situação</th>{CATEGORIES.map(([k, l]) => <th scope="col" key={k}>{l}</th>)}<th scope="col">Problemas</th></tr></thead>
        {audit.pages.map((p) => {
          const s = p.lighthouse.mobile?.scores ?? p.lighthouse.desktop?.scores ?? {};
          const isOpen = open === p.url;
          return (
            <tbody key={p.url} id={isOpen ? 'pagina-aberta' : undefined}>
              <tr className={isOpen ? 'open' : ''}><th scope="row"><button className="link" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? '' : p.url)}>{p.path}</button></th><td className={p.ok ? '' : 'bad'}>{p.ok ? 'Abriu' : p.error}</td>{CATEGORIES.map(([k]) => <td key={k}><Score value={s[k]} /></td>)}<td>{p.issueCount ? <><i className={`dot ${p.worst}`} /> {p.issueCount}</> : <span className="muted">nenhum</span>}</td></tr>
              {isOpen && <tr><td colSpan={7}><PageDetail page={p} running={running} onIssues={() => go('problemas', p.url)} onShots={() => go('telas', p.url)} onRetest={() => onRun({ onlyUrls: [p.url] })} /></td></tr>}
            </tbody>
          );
        })}
      </table></div>
      {crawl.pending.length > 0 && <details className="fold"><summary>{plural(crawl.found - crawl.tested, 'página encontrada e não testada', 'páginas encontradas e não testadas')}</summary><p><button className="btn small" disabled={running} onClick={() => onRun({ wholeDomain: audit.options.wholeDomain, maxPages: Math.min(1000, crawl.found + 50) })}>Testar também estas</button></p><p className="chips">{crawl.pending.map((u) => <PagePath key={u} url={u} />)}</p></details>}
      {crawl.skipped.length > 0 && <details className="fold"><summary>{plural(crawl.skipped.length, 'endereço ignorado', 'endereços ignorados')}</summary><ul className="evidence">{crawl.skipped.map((s) => <li key={s.url}><PagePath url={s.url} /><span>{s.reason}</span></li>)}</ul></details>}
    </>
  );
}

function Shots({ audit, page, setPage }: { audit: Audit; page: string; setPage: (p: string) => void }) {
  const withShots = audit.pages.filter((p) => p.screenshots.length);
  const current = withShots.find((p) => p.url === page) ?? withShots[0];
  const [zoom, setZoom] = useState<Page['screenshots'][number] | null>(null);
  if (!current) return <Empty title="Este teste não tem telas" />;
  const src = (f: string) => file(audit.projectId, audit.id, f);
  return (
    <>
      <div className="filters"><label className="inline">Página<select value={current.url} onChange={(e) => setPage(e.target.value)}>{withShots.map((p) => <option key={p.url} value={p.url}>{p.path}</option>)}</select></label><a className="btn" href={to.simulator(audit.projectId)}>Abrir simulador</a></div>
      <ul className="shots">{[...current.screenshots].sort((a, b) => a.width - b.width).map((s) => (
        <li key={s.file} style={{ width: `clamp(120px, ${Math.round(s.width / 4.2)}px, 100%)` }}><button onClick={() => setZoom(s)} aria-label={`Ampliar ${s.name}`}><img src={src(s.file)} alt={`${current.path} em ${s.name}`} loading="lazy" style={{ aspectRatio: `${s.width} / ${s.height}` }} /></button><b>{s.name}</b><small>{s.width} × {s.height}</small></li>))}</ul>
      {zoom && <Dialog wide title={`${current.path} em ${zoom.name}`} onClose={() => setZoom(null)}><div className="zoom"><img src={src(zoom.file)} alt="" style={{ maxWidth: zoom.width }} /></div></Dialog>}
    </>
  );
}

function Summary({ audit, go, ask }: { audit: Audit; go: (tab: string, page?: string) => void; ask: (ids: string[]) => void }) {
  const top = audit.issues.slice(0, 5);
  return (
    <>
      <section><ScoreBoard scores={audit.scores} /></section>
      <section>
        <h2>Mapa do site</h2>
        <p className="muted">Cada quadro é uma página, com o número de problemas. A cor mostra o mais grave.</p>
        <SiteMap tiles={tilesOf(audit.pages)} onPick={(u) => go('paginas', u)} /><MapLegend />
      </section>
      {audit.diff && (
        <section>
          <h2>Desde {dateTime(audit.diff.previousAt)}</h2>
          <p className="lead">{plural(audit.diff.fixed.length, 'problema corrigido', 'problemas corrigidos')}, {plural(audit.diff.fresh.length, 'novo', 'novos')}, {plural(audit.diff.persisting.length, 'ainda aberto', 'ainda abertos')}.</p>
          {audit.diff.fixed.length > 0 && <ul className="fixed">{audit.diff.fixed.map((f) => <li key={f.id}><Check size={16} aria-hidden="true" />{f.title}</li>)}</ul>}
        </section>
      )}
      <section>
        <div className="section-head"><h2>Comece por estes</h2>{audit.issues.length > 0 && <button className="btn" onClick={() => go('problemas')}>Ver {audit.issues.length === 1 ? 'o problema' : `os ${audit.issues.length} problemas`}</button>}</div>
        {top.length ? <ul className="issues">{top.map((i) => <IssueRowLite key={i.id} issue={i} onPrompt={() => ask([i.id])} />)}</ul> : <Empty title="Nenhum problema encontrado" />}
      </section>
      {audit.warnings.length > 0 && <details className="fold"><summary><TriangleAlert size={16} aria-hidden="true" />{plural(audit.warnings.length, 'aviso', 'avisos')} sobre este teste</summary><ul className="evidence">{audit.warnings.map((w) => <li key={w}><span>{w}</span></li>)}</ul></details>}
    </>
  );
}
const IssueRowLite = ({ issue, onPrompt }: { issue: Issue; onPrompt: () => void }) => (
  <li className="issue lite"><span className="issue-title"><i className={`dot ${issue.severity}`} /><span><b>{issue.title}</b><small>{issue.description}</small></span></span><button className="btn small" onClick={onPrompt}><Copy size={15} />Gerar prompt</button></li>
);

export function AuditView({ projectId, auditId, tab, running, onRun, toast }: Props) {
  const [audit, setAudit] = useState<Audit | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState('');
  const [prompt, setPrompt] = useState<string[] | null>(null);
  const [pdf, setPdf] = useState(false);
  useEffect(() => { setAudit(null); setError(''); setPage(''); let live = true; api<Audit>(`/projects/${projectId}/audits/${auditId}`).then((a) => live && setAudit(a), (e) => live && setError(e.message)); return () => { live = false; }; }, [projectId, auditId]);
  const failed = useMemo(() => audit?.security.checks.filter((c) => !c.ok) ?? [], [audit]);
  if (error) return <Empty title={error}><a href={to.project(projectId)}>Voltar ao projeto</a></Empty>;
  if (!audit) return <Busy>Abrindo o teste</Busy>;
  const go = (t: string, p = '') => { setPage(p); location.hash = to.audit(projectId, auditId, t); };
  const url = (format: string) => `/api/projects/${projectId}/audits/${auditId}/export/${format}`;
  const savePdf = async () => {
    setPdf(true);
    try {
      const blob = await api<Blob>(`/projects/${projectId}/audits/${auditId}/export/pdf`);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `relatorio-${audit.projectName.replace(/[^\p{L}\d-]+/gu, '-').toLowerCase()}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (e) { toast((e as Error).message, true); } finally { setPdf(false); }
  };
  return (
    <>
      <header className="page-head">
        <div><h1><a href={to.project(projectId)}>{audit.projectName}</a></h1><p>Teste de {dateTime(audit.createdAt)}, {plural(audit.pages.length, 'página', 'páginas')} em {duration(audit.durationMs)}</p><SeverityCounts severity={audit.severity} /></div>
        <div className="actions">
          <button className="btn" disabled={running} onClick={() => onRun(audit.options.onlyUrls ? { onlyUrls: audit.options.onlyUrls } : { wholeDomain: audit.options.wholeDomain })}><RotateCw size={16} />Testar de novo</button>
          <Menu label="Exportar" trigger="Exportar">
            <a href={url('html') + '?view=1'} target="_blank" rel="noreferrer"><ExternalLink size={16} />Ver relatório</a>
            <a href={url('html')} download><Download size={16} />HTML para publicar</a>
            <a href={url('csv')} download><Download size={16} />Planilha (CSV)</a>
            <a href={url('md')} download><Download size={16} />Prompt com tudo (MD)</a>
            <a href={url('json')} download><Download size={16} />Dados (JSON)</a>
          </Menu>
          <button className="btn primary" disabled={pdf} onClick={savePdf}><Download size={16} />{pdf ? 'Gerando PDF' : 'Baixar PDF'}</button>
        </div>
      </header>
      <nav className="tabs" aria-label="Partes do resultado">{TABS.map(([id, label]) => <a key={id} href={to.audit(projectId, auditId, id)} aria-current={tab === id ? 'page' : undefined}>{label}{id === 'problemas' && <span>{audit.issues.length}</span>}{id === 'paginas' && <span>{audit.pages.length}</span>}{id === 'cores' && Boolean(audit.colors?.failing) && <span>{audit.colors!.failing}</span>}{id === 'seguranca' && failed.length > 0 && <span>{failed.length}</span>}</a>)}</nav>
      {tab === 'resumo' && <Summary audit={audit} go={go} ask={setPrompt} />}
      {tab === 'problemas' && <Issues audit={audit} page={page} setPage={setPage} ask={setPrompt} />}
      {tab === 'paginas' && <Pages audit={audit} open={page} setOpen={setPage} go={go} running={running} onRun={onRun} />}
      {tab === 'cores' && <Colors audit={audit} onPrompt={() => setPrompt(['axe-color-contrast'])} toast={toast} />}
      {tab === 'telas' && <Shots audit={audit} page={page} setPage={setPage} />}
      {tab === 'seguranca' && (
        <>
          <p className="lead">{failed.length ? `${plural(failed.length, 'item para ajustar', 'itens para ajustar')} de ${audit.security.checks.length} verificados.` : 'Tudo certo nos itens verificados.'} {audit.links.skipped ? '' : `${plural(audit.links.checked, 'link conferido', 'links conferidos')}, ${plural(audit.links.broken.length, 'quebrado', 'quebrados')}${audit.links.inconclusive ? `, ${audit.links.inconclusive} em sites que não aceitam conferência automática` : ''}.`}</p>
          <ul className="checks">{[...audit.security.checks].sort((a, b) => Number(a.ok) - Number(b.ok)).map((c) => <li key={c.id}>{c.ok ? <Check size={18} className="good" aria-label="Ok" /> : <TriangleAlert size={18} className="bad" aria-label="Ajustar" />}<div><b>{c.name}</b><p>{c.detail}</p>{!c.ok && c.fix && <p className="muted">{c.fix}</p>}</div>{!c.ok && <button className="btn small" onClick={() => setPrompt(['sec-' + c.id])}><Copy size={15} />Gerar prompt</button>}</li>)}</ul>
          <p className="muted">São verificações do que o site mostra publicamente. Não substituem um teste de invasão.</p>
        </>
      )}
      {prompt && <PromptDialog audit={audit} ids={prompt} onClose={() => setPrompt(null)} toast={toast} />}
    </>
  );
}
