import { useState } from 'react';
import { ExternalLink, MonitorSmartphone, Pencil, RotateCw, Trash2 } from 'lucide-react';
import { CATEGORIES, dateTime, duration, file, plural, to } from '../lib';
import type { AuditSummary, Config, Job, Project, RunOptions } from '../types';
import { Depth, Dialog, Empty, Menu, Score, SeverityCounts } from '../ui';
import { Live } from './Live';

/** Só com dois testes completos ou mais: um ponto isolado não mostra tendência. */
function Trend({ audits }: { audits: AuditSummary[] }) {
  const list = audits.filter((a) => !a.partial && Object.keys(a.scores).length).slice(0, 12).reverse();
  if (list.length < 2) return null;
  return (
    <section>
      <h2>Evolução das notas</h2>
      <div className="trends">{CATEGORIES.map(([key, label]) => {
        const values = list.map((a) => a.scores[key] ?? 0);
        const x = (i: number) => 4 + (i / (values.length - 1)) * 192;
        const y = (v: number) => 56 - (v / 100) * 50;
        const change = values[values.length - 1] - values[0];
        return (
          <figure key={key}>
            <figcaption>{label}<Score value={values[values.length - 1]} /></figcaption>
            <svg viewBox="0 0 200 62" role="img" aria-label={`${label}: ${values.join(', ')}`}>
              <line x1="0" x2="200" y1={y(90)} y2={y(90)} className="guide" />
              <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
              {values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3"><title>{`${dateTime(list[i].createdAt)}: ${v}`}</title></circle>)}
            </svg>
            <p>{change === 0 ? 'Igual ao primeiro teste' : `${Math.abs(change)} ${Math.abs(change) === 1 ? 'ponto' : 'pontos'} ${change > 0 ? 'acima' : 'abaixo'} do primeiro`}</p>
          </figure>
        );
      })}</div>
      <p className="muted">A linha tracejada marca 90, a partir de onde a nota é boa.</p>
    </section>
  );
}

const PRESET: Record<string, string> = { rapido: 'Rápido', completo: 'Completo', total: 'Site inteiro', paginas: 'Páginas escolhidas' };

export function ProjectView({ project, job, config, onRun, onCancel, onEdit, onDelete, onDeleteAudit }: {
  project: Project; job?: Job; config: Config | null; onRun: (o: RunOptions) => Promise<void>; onCancel: (id: string) => void; onEdit: () => void; onDelete: () => void; onDeleteAudit: (a: AuditSummary) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [options, setOptions] = useState<RunOptions>({ preset: 'completo' });
  const cover = project.audits.find((a) => a.cover && !a.partial) ?? project.audits.find((a) => a.cover);
  return (
    <>
      <header className="page-head project-head">
        {cover && <div className="project-cover" style={{ viewTransitionName: `capa-${project.id}` }}><img src={file(project.id, cover.id, cover.cover!)} alt={`Página inicial de ${project.name}`} /></div>}
        <div>
          <h1>{project.name}</h1>
          <p><a href={project.url} target="_blank" rel="noreferrer">{project.url} <ExternalLink size={14} aria-label="abre em nova aba" /></a></p>
          <div className="actions">
            <button className="btn primary" disabled={Boolean(job)} onClick={() => setAsking(true)}><RotateCw size={16} />{project.audits.length ? 'Testar de novo' : 'Testar site'}</button>
            <a className="btn" href={to.simulator(project.id)}><MonitorSmartphone size={16} />Simular telas</a>
            <Menu label="Opções do projeto"><button onClick={onEdit}><Pencil size={16} />Editar projeto</button><button className="danger" onClick={onDelete}><Trash2 size={16} />Excluir projeto</button></Menu>
          </div>
        </div>
      </header>
      {job && <Live job={job} onCancel={() => onCancel(job.id)} />}
      <Trend audits={project.audits} />
      {(project.audits.length > 0 || !job) && <section>
        <h2>Histórico</h2>
        {project.audits.length ? (
          <div className="scroll"><table className="table">
            <thead><tr><th scope="col">Teste</th><th scope="col">Páginas</th>{CATEGORIES.map(([k, l]) => <th scope="col" key={k}>{l}</th>)}<th scope="col">Problemas</th><th scope="col">Desde o anterior</th><td /></tr></thead>
            <tbody>{project.audits.map((a) => (
              <tr key={a.id}>
                <th scope="row"><a href={to.audit(project.id, a.id)}>{dateTime(a.createdAt)}</a><small>{PRESET[a.preset] ?? 'Teste'}, {duration(a.durationMs)}</small></th>
                <td>{a.pageCount}</td>{CATEGORIES.map(([k]) => <td key={k}><Score value={a.scores[k]} /></td>)}
                <td><SeverityCounts severity={a.severity} /></td>
                <td>{a.diff ? `${plural(a.diff.fixed, 'corrigido', 'corrigidos')}, ${plural(a.diff.fresh, 'novo', 'novos')}` : <span className="muted">primeiro teste</span>}</td>
                <td><button className="icon" aria-label={`Excluir teste de ${dateTime(a.createdAt)}`} onClick={() => onDeleteAudit(a)}><Trash2 size={16} /></button></td>
              </tr>))}</tbody>
          </table></div>
        ) : <Empty title="Este site ainda não foi testado">Use "Testar site" para encontrar as páginas e avaliar cada uma.</Empty>}
      </section>}
      {asking && (
        <Dialog title={`Testar ${project.name}`} onClose={() => setAsking(false)}>
          <Depth config={config} value={options} onChange={setOptions} />
          <footer><button className="btn" onClick={() => setAsking(false)}>Cancelar</button><button className="btn primary" onClick={() => { setAsking(false); onRun(options); }}>Testar site</button></footer>
        </Dialog>
      )}
    </>
  );
}
