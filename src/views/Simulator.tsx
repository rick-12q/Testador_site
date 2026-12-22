import { useEffect, useRef, useState } from 'react';
import { AppWindow, Camera, RefreshCw, RotateCcwSquare } from 'lucide-react';
import { api, to } from '../lib';
import type { Audit, Config, Project } from '../types';
import { Busy } from '../ui';

const KIND = { mobile: 'Celulares', tablet: 'Tablets', desktop: 'Computadores' } as const;

export function Simulator({ project, config, toast }: { project: Project; config: Config | null; toast: (t: string, bad?: boolean) => void }) {
  const [url, setUrl] = useState(project.url);
  const [paths, setPaths] = useState<string[]>([]);
  const [framable, setFramable] = useState(true);
  const [deviceId, setDeviceId] = useState('mobile');
  const [landscape, setLandscape] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [busy, setBusy] = useState<'' | 'shot' | 'window'>('');
  const [vision, setVision] = useState('');
  const [reload, setReload] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(800);

  useEffect(() => {
    const last = project.audits.find((a) => !a.partial);
    if (last) api<Audit>(`/projects/${project.id}/audits/${last.id}`).then((a) => { setPaths(a.pages.filter((p) => p.ok).map((p) => p.url)); setFramable(a.security.framable); setUrl(a.url); }, () => {});
  }, [project.id]);
  useEffect(() => { const o = new ResizeObserver(([e]) => setRoom(e.contentRect.width)); if (stage.current) o.observe(stage.current); return () => o.disconnect(); }, []);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot); }, [shot]);
  useEffect(() => setShot(null), [url, deviceId, landscape]);

  const device = config?.devices.find((d) => d.id === deviceId);
  const turn = landscape && device?.kind !== 'desktop';
  const [w, h] = device ? (turn ? [device.height, device.width] : [device.width, device.height]) : [393, 852];
  const scale = Math.min(1, (room - 18) / w, Math.max(420, window.innerHeight - 230) / h) // 18 = bordas da moldura;
  const body = { url, device: deviceId, landscape: turn, vision };
  const photo = async (fullPage: boolean) => { setBusy('shot'); try { setShot(URL.createObjectURL(await api<Blob>('/simulate', 'POST', { ...body, fullPage }))); } catch (e) { toast((e as Error).message, true); } finally { setBusy(''); } };
  const open = async () => { setBusy('window'); try { await api('/simulate/open', 'POST', body); toast('Janela aberta no computador.'); } catch (e) { toast((e as Error).message, true); } finally { setBusy(''); } };
  const live = framable && !shot && !vision;

  return (
    <>
      <header className="page-head"><div><h1>Simular telas</h1><p><a href={to.project(project.id)}>{project.name}</a></p></div>
        <div className="actions"><button className="btn" disabled={Boolean(busy)} onClick={() => photo(true)}><Camera size={16} />Fotografar página inteira</button><button className="btn primary" disabled={Boolean(busy)} onClick={open}><AppWindow size={16} />{busy === 'window' ? 'Abrindo janela' : 'Abrir em janela real'}</button></div>
      </header>
      <div className="sim">
        <div className="sim-controls">
          <label>Página{paths.length ? <select value={url} onChange={(e) => setUrl(e.target.value)}>{paths.map((p) => <option key={p} value={p}>{decodeURI(new URL(p).pathname + new URL(p).hash)}</option>)}</select> : <input value={url} onChange={(e) => setUrl(e.target.value)} />}</label>
          <label>Visão<select value={vision} onChange={(e) => { setVision(e.target.value); setShot(null); }}><option value="">Comum</option>{config?.vision.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
          {(['mobile', 'tablet', 'desktop'] as const).map((k) => (
            <fieldset key={k}><legend>{KIND[k]}</legend>{config?.devices.filter((d) => d.kind === k).map((d) => <label key={d.id} className="device"><input type="radio" name="device" checked={d.id === deviceId} onChange={() => setDeviceId(d.id)} /><span>{d.name}<small>{d.width} × {d.height}</small></span></label>)}</fieldset>))}
        </div>
        <div className="sim-main">
          <div className="sim-bar">
            <span>{w} × {h}{scale < 1 ? `, mostrado em ${Math.round(scale * 100)}%` : ''}</span>
            <button className="btn small" disabled={device?.kind === 'desktop'} aria-pressed={turn} onClick={() => setLandscape(!landscape)}><RotateCcwSquare size={15} />Girar</button>
            <button className="btn small" onClick={() => { setShot(null); setReload(reload + 1); }}><RefreshCw size={15} />{shot && framable && !vision ? 'Voltar ao vivo' : 'Recarregar'}</button>
          </div>
          <div className="stage" ref={stage}>
            {busy === 'shot' && <Busy>Fotografando em {device?.name}</Busy>}
            <div className={`frame ${device?.kind ?? ''}`} style={{ width: w * scale, height: h * scale }}>
              {live && <iframe key={reload + url} title={`${project.name} em ${device?.name}`} src={url} style={{ width: w, height: h, transform: `scale(${scale})` }} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" />}
              {shot && <div className="frame-shot"><img src={shot} alt={`${url} em ${device?.name}`} /></div>}
              {!live && !shot && <div className="frame-off"><p>{vision ? 'Para simular a visão, a ferramenta fotografa a tela.' : 'Este site não permite ser exibido dentro de outra página.'}</p><button className="btn" disabled={Boolean(busy)} onClick={() => photo(false)}><Camera size={16} />Fotografar esta tela</button></div>}
            </div>
          </div>
          <p className="muted">Aqui a largura é a do aparelho, mas o toque e a identificação são os do seu computador. "Abrir em janela real" e as fotos imitam também isso.</p>
        </div>
      </div>
    </>
  );
}
