import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { file, pathOf, plural } from '../lib';
import type { Audit, ColorPair } from '../types';
import { Empty, Segmented } from '../ui';

const num = (n: number) => n.toLocaleString('pt-BR');

function Pair({ pair, toast }: { pair: ColorPair; toast: (t: string, bad?: boolean) => void }) {
  const copy = (hex: string) => navigator.clipboard.writeText(hex).then(() => toast(`${hex} copiado.`), () => toast('O navegador bloqueou a cópia.', true));
  return (
    <li className="pair">
      <div className="pair-sample" style={{ background: pair.bg, color: pair.fg }}><b>Aa</b><span>{pair.required === 3 ? 'Usado em texto grande' : 'Texto de exemplo'}</span></div>
      <div className="pair-info">
        <p><b className={pair.ok ? 'good' : 'bad'}>{num(pair.ratio)}</b> {pair.ok ? `passa, nível ${pair.level}${pair.required === 3 ? ' (só para texto grande)' : ''}` : `reprovado, o mínimo é ${num(pair.required)}`}</p>
        <p className="muted"><code>{pair.fg}</code> sobre <code>{pair.bg}</code>, {plural(pair.count, 'texto', 'textos')} em {plural(pair.pages.length, 'página', 'páginas')}</p>
        <details><summary>Onde aparece</summary><ul className="evidence">{pair.examples.map((e, i) => <li key={i}><a href={e.page} target="_blank" rel="noreferrer">{pathOf(e.page)}</a><code>{e.selector}</code></li>)}</ul></details>
      </div>
      {pair.suggestion && (
        <div className="pair-fix">
          <div className="pair-sample" style={{ background: pair.bg, color: pair.suggestion.fg }}><b>Aa</b><span>Sugestão, {num(pair.suggestion.ratio)}</span></div>
          <button className="btn small" onClick={() => copy(pair.suggestion!.fg)}><Copy size={15} />{pair.suggestion.fg}</button>
        </div>
      )}
    </li>
  );
}

export function Colors({ audit, onPrompt, toast }: { audit: Audit; onPrompt: () => void; toast: (t: string, bad?: boolean) => void }) {
  const [show, setShow] = useState<'fail' | 'all'>(audit.colors?.failing ? 'fail' : 'all');
  const [vision, setVision] = useState('');
  if (!audit.colors) return <Empty title="Este teste é anterior à medição de cores">Teste o site de novo para ver contrastes e simulações de visão.</Empty>;
  const { pairs, failing, review, vision: views } = audit.colors;
  const src = (f: string) => file(audit.projectId, audit.id, f);
  const current = views.find((v) => v.id === vision)?.file ?? audit.cover;
  const list = show === 'fail' ? pairs.filter((p) => !p.ok) : pairs;
  return (
    <>
      <section>
        <div className="section-head"><h2>Contraste dos textos</h2>
          {failing > 0 && <><Segmented label="Mostrar" value={show} onChange={setShow} options={[['fail', `Reprovadas ${failing}`], ['all', `Todas ${pairs.length}`]]} /><button className="btn primary" onClick={onPrompt}><Copy size={16} />Gerar prompt</button></>}
        </div>
        <p className="lead">{!pairs.length ? 'Nenhum texto sobre cor sólida foi encontrado.' : failing ? `${plural(failing, 'combinação de cores é difícil', 'combinações de cores são difíceis')} de ler, entre ${pairs.length} medidas.` : <><Check size={18} className="good" aria-hidden="true" /> As {pairs.length} combinações medidas passam no mínimo de leitura.</>}</p>
        <p className="muted">O mínimo é 4,5 para texto comum e 3 para texto grande (WCAG AA). A sugestão é a cor mais próxima da sua que passa.</p>
        <ul className="pairs">{list.map((p) => <Pair key={p.fg + p.bg + p.required} pair={p} toast={toast} />)}</ul>
      </section>
      {current && views.length > 0 && (
        <section>
          <h2>Como outras pessoas veem</h2>
          <Segmented label="Tipo de visão" value={vision} onChange={setVision} options={[['', 'Visão comum'], ...views.map((v): [string, string] => [v.id, v.name])]} />
          <div className="vision"><img src={src(current)} alt={`Página inicial: ${views.find((v) => v.id === vision)?.name ?? 'visão comum'}`} /></div>
          <p className="muted">Confira se botões, links e avisos continuam distinguíveis sem depender só da cor. Para ver outras páginas, use o simulador de telas.</p>
        </section>
      )}
      {review.length > 0 && <details className="fold"><summary>{plural(review.length, 'texto para conferir', 'textos para conferir')} a olho</summary><p className="muted">Ficam sobre imagem, degradê ou transparência, onde a medição automática não é confiável.</p><ul className="evidence">{review.map((r, i) => <li key={i}><a href={r.page} target="_blank" rel="noreferrer">{pathOf(r.page)}</a><code>{r.selector}</code></li>)}</ul></details>}
    </>
  );
}
