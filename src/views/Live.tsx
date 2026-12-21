import { useEffect, useState } from 'react';
import { duration } from '../lib';
import type { Job } from '../types';
import { MapLegend, SiteMap } from '../ui';

const PHASES: [string, string][] = [['discover', 'Descobrir páginas'], ['pages', 'Testar páginas'], ['lighthouse', 'Lighthouse'], ['links', 'Links'], ['security', 'Segurança']];

export function Live({ job, onCancel, linked }: { job: Job; onCancel: () => void; linked?: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const { phase, message, pages, found = 0, done, total } = job.progress;
  const at = PHASES.findIndex(([p]) => p === phase);
  const finished = pages.filter((p) => p.state !== 'running').length;
  const waiting = phase === 'pages' ? Math.max(0, Math.min(found, job.maxPages) - pages.length) : 0;
  return (
    <section className="live" aria-label={`Teste em andamento: ${job.projectName}`}>
      <header>
        <div>
          <h2>{linked ? <a href={`#/projeto/${job.projectId}`}>{job.projectName}</a> : 'Teste em andamento'}</h2>
          <p role="status">{message}{total ? ` (${(done ?? 0) + (phase === 'lighthouse' ? 1 : 0)} de ${total})` : ''}</p>
        </div>
        <span className="live-time">{duration(now - new Date(job.createdAt).getTime())}</span>
        <button className="btn" onClick={onCancel}>Cancelar</button>
      </header>
      <ol className="phases">{PHASES.map(([id, label], i) => <li key={id} className={i < at ? 'past' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>{label}{id === 'pages' && pages.length > 0 ? `: ${finished}` : ''}</li>)}</ol>
      {pages.length > 0 && <><SiteMap tiles={pages} waiting={waiting} /><MapLegend /></>}
    </section>
  );
}
