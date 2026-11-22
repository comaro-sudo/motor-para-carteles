import { useEffect, useRef, useState } from 'react';
import { assetUrl } from '../lib/assets';
import { repairImage, suggestRepairRegions, suggestScreenshotRegions, suggestTextRegions } from '../lib/clean';
import { UI_LAYOUTS } from '../model/imaging/repair';
import type { Asset, Crop } from '../model/types';

/** Repairs are explicit, previewed and reversible. Rectangles and brush marks use image fractions. */
export function CleanPanel({ asset, original, donors, onApply, onClose }: { asset: Asset; original?: Asset; donors: Asset[]; onApply: (a: Asset) => void; onClose: () => void }) {
  const [boxes, setBoxes] = useState<Crop[]>(asset.edits?.overlays ?? []);
  const [tool, setTool] = useState<'box' | 'brush'>('box');
  const [donor, setDonor] = useState('');
  const [preview, setPreview] = useState<Asset | null>(null);
  const [split, setSplit] = useState(50);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const start = useRef<{ x: number; y: number } | null>(null);
  const workerGeneration = useRef(0);
  useEffect(() => () => { workerGeneration.current++; }, []);
  const point = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };
  const mark = (p: { x: number; y: number }) => ({ x: Math.max(0, p.x - 0.015), y: Math.max(0, p.y - 0.015), w: Math.min(0.03, 1 - Math.max(0, p.x - 0.015)), h: Math.min(0.03, 1 - Math.max(0, p.y - 0.015)) });
  const run = async (mode: 'patch' | 'twin' | 'gradient' | 'ai') => {
    const gen = ++workerGeneration.current;
    setBusy(true); setError('');
    try {
      const result = await repairImage(asset, boxes, mode, donors.find((a) => a.id === donor));
      if (gen === workerGeneration.current) setPreview(result);
    } catch (e) { if (gen === workerGeneration.current) setError(e instanceof Error ? e.message : String(e)); }
    finally { if (gen === workerGeneration.current) setBusy(false); }
  };
  const before = original ?? asset;
  const after = preview ?? asset;
  return <div className="modal-backdrop" style={{ zIndex: 20 }} onMouseDown={(e) => { e.stopPropagation(); }}>
    <div className="modal" role="dialog" aria-label="Image clean-up" data-testid="clean-panel">
      <h2>Image clean-up — {asset.name}</h2>
      <p className="hint">Mark unwanted areas with a box or brush. Preview the repair, then apply it. Originals are kept for Revert.</p>
      <div style={{ position: 'relative', width: `min(100%, ${55 * asset.width / asset.height}vh)`, aspectRatio: `${asset.width}/${asset.height}`, overflow: 'hidden', background: 'repeating-conic-gradient(#555 0% 25%, #333 0% 50%) 0 / 16px 16px' }}>
        <img src={assetUrl(before.id)} alt="Before" style={{ width: '100%', height: '100%', objectFit: 'contain', position: 'absolute' }} />
        <img src={assetUrl(after.id)} alt="After" style={{ width: '100%', height: '100%', objectFit: 'contain', position: 'absolute', clipPath: `inset(0 0 0 ${split}%)` }} />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'crosshair', touchAction: 'none' }}
          onPointerDown={(e) => { if (busy) return; e.currentTarget.setPointerCapture(e.pointerId); start.current = point(e); setPreview(null); if (tool === 'brush') setBoxes((b) => [...b, mark(start.current!)]); }}
          onPointerMove={(e) => { if (start.current && tool === 'brush') { const p = point(e); setBoxes((b) => [...b, mark(p)]); } }}
          onPointerUp={(e) => { const p = point(e), s = start.current; start.current = null; if (s && tool === 'box' && Math.abs(p.x - s.x) > 0.003 && Math.abs(p.y - s.y) > 0.003) setBoxes((b) => [...b, { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) }]); }}>
          {!preview && boxes.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} fill="#f472b655" stroke="#f472b6" strokeWidth={0.002} />)}
        </svg>
      </div>
      <label className="field">Before / after<input aria-label="Before / after" type="range" min="0" max="100" value={split} onChange={(e) => setSplit(+e.target.value)} /></label>
      <div className="version-row">
        <button type="button" disabled={busy} onClick={() => setTool('box')}>Box{tool === 'box' ? ' ✓' : ''}</button>
        <button type="button" disabled={busy} onClick={() => setTool('brush')}>Brush{tool === 'brush' ? ' ✓' : ''}</button>
        <button type="button" disabled={busy} onClick={() => { setBoxes([]); setPreview(null); }}>Clear marks</button>
        <button type="button" disabled={busy || !boxes.length} onClick={() => { setBoxes((b) => b.slice(0, -1)); setPreview(null); }}>Undo mark</button>
        <button type="button" disabled={busy} onClick={() => { setBoxes(UI_LAYOUTS.story); setPreview(null); }}>Mark story UI</button>
        <button type="button" disabled={busy} onClick={() => { setBoxes(UI_LAYOUTS.post); setPreview(null); }}>Mark post UI</button>
        <button type="button" disabled={busy} onClick={async () => { setBoxes(await suggestRepairRegions(asset)); setPreview(null); }}>Suggest tags</button>
        <button type="button" disabled={busy} onClick={async () => {
          const suggested = await suggestScreenshotRegions(asset);
          if (suggested.length) { setBoxes(suggested); setPreview(null); setError(''); }
          else setError('No confident post/story UI match. Use the guide buttons or mark regions manually.');
        }}>Suggest screenshot UI</button>
        <button type="button" disabled={busy} data-testid="find-text" title="AI text detector: adds a mark on every bit of text it finds (also graffiti and shirt prints; remove the ones to keep)" onClick={async () => {
          setBusy(true); setError('');
          try {
            const found = await suggestTextRegions(asset);
            if (found.length) { setBoxes((b) => [...b, ...found]); setPreview(null); }
            else setError('No text found.');
          } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
          finally { setBusy(false); }
        }}>Find text (AI)</button>
      </div>
      <p className="hint">Post/story marks and found text are starting points: review them before repair. AI fill handles most areas (walls, sky, UI bars); patch fill suits small textures; a clean duplicate is best on people and lettering.</p>
      <select aria-label="Clean duplicate" value={donor} disabled={busy} onChange={(e) => setDonor(e.target.value)}><option value="">Choose a clean duplicate…</option>{donors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <div className="version-row">
        <button type="button" disabled={busy || !boxes.length} onClick={() => void run('ai')} data-testid="ai-fill" title="AI fill (MI-GAN, on this PC): rebuilds the marked areas from their surroundings; bigger areas than patch fill">Preview AI fill</button>
        <button type="button" disabled={busy || !boxes.length} onClick={() => void run('patch')}>Preview patch fill</button>
        <button type="button" disabled={busy || !boxes.length || !donor} onClick={() => void run('twin')}>Preview repair from duplicate</button>
        <button type="button" disabled={busy} onClick={() => void run('gradient')}>Preview gradient logo key</button>
      </div>
      {busy && <p role="status">Preparing repair…</p>}{error && <p className="form-error" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={!preview || busy} onClick={() => preview && onApply(preview)}>Apply preview</button></div>
    </div>
  </div>;
}
