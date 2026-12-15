import { useMemo } from 'react';
import { familyWeights, useFonts } from '../lib/fonts';
import { PRESETS } from '../model/presets';
import type { FlyerElement, ImageElement, Role, TextElement } from '../model/types';
import { useDoc, useSelected } from '../store/docStore';
import { useProject } from '../store/projectStore';
import { actions } from '../lib/actions';
import { useUi } from '../store/uiStore';
import { faceOverlaps } from '../model/faceLayout';
import { tapeFor } from '../model/tape';
import { measureText } from '../lib/measure';
import { ColorField, NumberField, Row } from './fields';
import { FontPicker } from './FontPicker';

const ROLES: Role[] = ['free', 'headliner', 'support', 'opener', 'meta'];

function PalettePicker({ onSelect }: { onSelect: (color: string) => void }) {
  const assets = useProject((s) => s.assets);
  const colors = useMemo(() => {
    const set = new Set<string>();
    for (const a of Object.values(assets)) {
      if (a.analysis?.palette) {
        for (const c of a.analysis.palette) set.add(c.toLowerCase());
      }
      if (a.analysis?.avg) set.add(a.analysis.avg.toLowerCase());
    }
    return Array.from(set).slice(0, 10);
  }, [assets]);
  if (!colors.length) return null;
  return (
    <div className="palette-swatches" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          title={`Set background to ${c}`}
          onClick={() => onSelect(c)}
          style={{
            width: 18,
            height: 18,
            backgroundColor: c,
            border: '1px solid rgba(128,128,128,0.5)',
            borderRadius: 3,
            cursor: 'pointer',
            padding: 0,
          }}
        />
      ))}
    </div>
  );
}

function ArtboardSection() {
  const ab = useDoc((s) => s.doc.artboard);
  const setPreset = useDoc((s) => s.setPreset);
  const updateArtboard = useDoc((s) => s.updateArtboard);
  const showFaces = useUi((s) => s.showFaces);
  const setShowFaces = useUi((s) => s.setShowFaces);
  const faceMode = useUi((s) => s.faceMode);
  const setFaceMode = useUi((s) => s.setFaceMode);
  return (
    <section>
      <h3>Artboard</h3>
      <Row label="Format">
        <select value={ab.presetId} onChange={(e) => setPreset(e.target.value)}>
          {(['Social', 'Print'] as const).map((g) => (
            <optgroup key={g} label={g}>
              {PRESETS.filter((p) => p.group === g).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Row>
      <Row label="Background">
        <div>
          <ColorField value={ab.background} onChange={(v) => updateArtboard({ background: v }, 'ab:bg')} />
          <PalettePicker onSelect={(v) => updateArtboard({ background: v }, 'ab:bg')} />
        </div>
      </Row>
      <p className="hint">
        {ab.width}×{ab.height}px{ab.bleed > 0 ? ` incl. ${ab.bleed}px bleed (red line = trim)` : ''}. Cyan = safe area.
      </p>
      <Row label="Faces">
        <input type="checkbox" checked={showFaces} onChange={(e) => setShowFaces(e.target.checked)} data-testid="show-faces" />
        <span className="hint" style={{ marginLeft: 6 }}>outline faces (green)</span>
      </Row>
      <Row label="">
        <button className={faceMode ? 'active' : ''} onClick={() => setFaceMode(!faceMode)} data-testid="mark-faces" title="Drag a box over a face the detector missed; ✕ removes a wrong one (e.g. a face on a poster)">
          {faceMode ? 'Done marking faces' : 'Mark faces…'}
        </button>
        <button
          onClick={() => {
            const photo = useDoc.getState().doc.elements.find((e) => e.type === 'image' && e.bind === 'mainPhoto');
            const asset = photo && photo.type === 'image' ? useProject.getState().assets[photo.assetId] : undefined;
            const id = asset?.mirrorOf ?? asset?.id;
            if (id) actions.openFaces([id]);
          }}
          data-testid="band-faces"
          title="The whole photo: mark which faces are band members and which are crowd / posters"
        >
          Band faces…
        </button>
      </Row>
      {faceMode && <p className="hint">Drag a box over a missed face. Click ✕ on a green box to remove it. Flyers you haven't edited are laid out again.</p>}
    </section>
  );
}

/** Not blocking: the user may want a layer over a face; just say so. */
function FaceWarning({ id }: { id: string }) {
  const doc = useDoc((s) => s.doc);
  const hit = faceOverlaps(doc, measureText).find((o) => o.elementId === id);
  if (!hit) return null;
  return <p className="hint face-warning">⚠ This layer covers {Math.round(hit.share * 100)}% of a face.</p>;
}

function CommonSection({ el }: { el: FlyerElement }) {
  const ab = useDoc((s) => s.doc.artboard);
  const update = useDoc((s) => s.updateElement);
  const set = (key: string, patch: Partial<FlyerElement>) => update(el.id, patch, `${el.id}:${key}`);
  return (
    <section>
      <h3>{el.type === 'text' ? 'Text layer' : 'Image layer'}</h3>
      <FaceWarning id={el.id} />
      {el.bind && (
        <p className="hint bound">
          Linked to show details ({el.bind.startsWith('photo:') ? 'additional photo' : el.bind}). Edit the content
          with <b>Show details</b>; position and styling are kept.
        </p>
      )}
      <Row label="Name">
        <input value={el.name} onChange={(e) => set('name', { name: e.target.value })} />
      </Row>
      <Row label="Role">
        <select value={el.role} onChange={(e) => set('role', { role: e.target.value as Role })}>
          {ROLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </Row>
      <div className="grid2">
        <Row label="X">
          <NumberField value={el.x * ab.width} onChange={(v) => set('x', { x: v / ab.width })} />
        </Row>
        <Row label="Y">
          <NumberField value={el.y * ab.height} onChange={(v) => set('y', { y: v / ab.height })} />
        </Row>
        <Row label="Width">
          <NumberField value={el.w * ab.width} min={10} onChange={(v) => set('w', { w: v / ab.width })} />
        </Row>
        <Row label="Rotate°">
          <NumberField value={el.rotation} step={1} onChange={(v) => set('rot', { rotation: v })} />
        </Row>
      </div>
      <Row label="Opacity">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={el.opacity}
          onChange={(e) => set('opacity', { opacity: parseFloat(e.target.value) })}
        />
      </Row>
    </section>
  );
}

function TextSection({ el }: { el: TextElement }) {
  const ab = useDoc((s) => s.doc.artboard);
  const update = useDoc((s) => s.updateElement);
  const families = useFonts((s) => s.families);
  const set = (key: string, patch: Partial<TextElement>) => update(el.id, patch, `${el.id}:${key}`);
  const weights = familyWeights(families, el.fontFamily);
  const fontPx = el.fontSize * ab.width;

  const changeFamily = (family: string) => {
    const ws = familyWeights(families, family);
    const nearest = ws.reduce((a, b) => (Math.abs(b - el.fontWeight) < Math.abs(a - el.fontWeight) ? b : a), ws[0]);
    update(el.id, { fontFamily: family, fontWeight: nearest });
  };

  return (
    <section>
      <h3>Typography</h3>
      <textarea
        id="text-content"
        rows={3}
        value={el.text}
        onChange={(e) => set('text', { text: e.target.value })}
      />
      <FontPicker value={el.fontFamily} onChange={changeFamily} />
      <div className="grid2">
        <Row label="Weight">
          <select value={el.fontWeight} onChange={(e) => set('weight', { fontWeight: Number(e.target.value) })}>
            {!weights.includes(el.fontWeight) && <option value={el.fontWeight}>{el.fontWeight}</option>}
            {weights.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Italic">
          <input type="checkbox" checked={el.italic} onChange={(e) => set('italic', { italic: e.target.checked })} />
        </Row>
        <Row label="Size px">
          <NumberField value={fontPx} min={1} onChange={(v) => set('size', { fontSize: v / ab.width })} />
        </Row>
        <Row label="Line ht">
          <NumberField value={el.lineHeight} step={0.05} digits={2} min={0.5} onChange={(v) => set('lh', { lineHeight: v })} />
        </Row>
        <Row label="Tracking em">
          <NumberField value={el.letterSpacing} step={0.01} digits={2} onChange={(v) => set('ls', { letterSpacing: v })} />
        </Row>
        <Row label="Align">
          <select value={el.align} onChange={(e) => set('align', { align: e.target.value as TextElement['align'] })}>
            <option>left</option>
            <option>center</option>
            <option>right</option>
          </select>
        </Row>
        <Row label="Stretch">
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={el.stretch ?? 1}
            onChange={(e) => set('stretch', { stretch: parseFloat(e.target.value) })}
          />
        </Row>
        <Row label="Shadow">
          <input
            type="checkbox"
            checked={!!el.shadow}
            onChange={(e) => set('shadow', { shadow: e.target.checked })}
          />
        </Row>
        <Row label="Background">
          <select
            value={el.label?.shape ?? 'none'}
            onChange={(e) =>
              set('label', {
                label: e.target.value === 'none' ? undefined : { fill: el.label?.fill ?? '#facc15', padding: el.label?.padding ?? 0.3, shape: e.target.value as NonNullable<TextElement['label']>['shape'] },
              })
            }
            data-testid="text-label"
          >
            <option value="none">None</option>
            <option value="box">Box</option>
            <option value="pill">Pill</option>
            <option value="starburst">Starburst</option>
          </select>
          {el.label && (
            <>
              <ColorField value={el.label.fill} onChange={(v) => set('labelFill', { label: { ...el.label!, fill: v } })} />
              <input type="range" min={0} max={1} step={0.05} value={el.label.padding} title="Padding" onChange={(e) => set('labelPad', { label: { ...el.label!, padding: parseFloat(e.target.value) } })} />
            </>
          )}
        </Row>
        <Row label="Arc">
          <input type="range" min={-1} max={1} step={0.05} value={el.arc ?? 0} onChange={(e) => set('arc', { arc: parseFloat(e.target.value) || undefined })} data-testid="text-arc" title="Bend the text along a curve (0 = straight)" />
        </Row>
      </div>
      <Row label="">
        <button
          type="button"
          onClick={() => {
            const lines = el.text.split('\n');
            const widest = Math.max(
              ...lines.map(
                (l) => measureText(l, el.fontFamily, el.fontWeight, !!el.italic) + (el.letterSpacing ?? 0) * l.length,
              ),
            );
            if (widest > 0) {
              const targetW = el.w * ab.width;
              const str = el.stretch ?? 1;
              const px = targetW / (str * widest);
              set('size', { fontSize: px / ab.width });
            }
          }}
          title="Adjust font size to fit layer width"
        >
          Re-fit font size
        </button>
      </Row>
      <Row label="Fill">
        <ColorField value={el.fill} onChange={(v) => set('fill', { fill: v })} />
      </Row>
      <div className="grid2">
        <Row label="Outline">
          <ColorField value={el.stroke} onChange={(v) => set('stroke', { stroke: v })} />
        </Row>
        <Row label="Width em">
          <NumberField
            value={el.strokeWidth}
            step={0.01}
            digits={2}
            min={0}
            onChange={(v) => set('sw', { strokeWidth: v })}
          />
        </Row>
      </div>
    </section>
  );
}

function ImageSection({ el }: { el: ImageElement }) {
  const ab = useDoc((s) => s.doc.artboard);
  const update = useDoc((s) => s.updateElement);
  const w = el.w * ab.width;
  const crop = el.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const zoom = Math.min(3, Math.max(1, Math.round((1 / Math.max(0.1, Math.min(crop.w, crop.h))) * 10) / 10));

  const changeZoom = (newZoom: number) => {
    const scale = 1 / newZoom;
    const aspect = crop.w > 0 ? crop.h / crop.w : 1;
    const nextW = Math.max(0.1, Math.min(1, scale));
    const nextH = Math.max(0.1, Math.min(1, scale * aspect));
    const nextX = Math.max(0, Math.min(1 - nextW, crop.x));
    const nextY = Math.max(0, Math.min(1 - nextH, crop.y));
    update(el.id, { crop: { x: nextX, y: nextY, w: nextW, h: nextH } }, `${el.id}:crop`);
  };

  const panXPct = crop.w < 1 ? Math.round((crop.x / (1 - crop.w)) * 100) : 0;
  const changePanX = (pct: number) => {
    const maxX = 1 - crop.w;
    const nextX = maxX > 0 ? (pct / 100) * maxX : 0;
    update(el.id, { crop: { ...crop, x: nextX } }, `${el.id}:crop`);
  };

  const panYPct = crop.h < 1 ? Math.round((crop.y / (1 - crop.h)) * 100) : 0;
  const changePanY = (pct: number) => {
    const maxY = 1 - crop.h;
    const nextY = maxY > 0 ? (pct / 100) * maxY : 0;
    update(el.id, { crop: { ...crop, y: nextY } }, `${el.id}:crop`);
  };

  return (
    <section>
      <h3>Image</h3>
      <Row label="B&amp;W">
        <input
          type="checkbox"
          checked={!!el.grayscale}
          onChange={(e) => update(el.id, { grayscale: e.target.checked })}
        />
      </Row>
      <Row label="Contrast">
        <input
          type="range"
          min={-100}
          max={100}
          step={1}
          value={el.contrast ?? 0}
          onChange={(e) => update(el.id, { contrast: Number(e.target.value) }, `${el.id}:contrast`)}
        />
      </Row>
      <Row label="Duotone">
        <input
          type="checkbox"
          checked={!!el.duotone}
          onChange={(e) => {
            if (e.target.checked) {
              update(el.id, { duotone: ['#111111', '#ffffff'] }, `${el.id}:duotone`);
            } else {
              update(el.id, { duotone: undefined }, `${el.id}:duotone`);
            }
          }}
        />
      </Row>
      {el.duotone && (
        <div className="grid2">
          <Row label="Dark">
            <ColorField
              value={el.duotone[0]}
              onChange={(c) => update(el.id, { duotone: [c, el.duotone![1]] }, `${el.id}:duotone`)}
            />
          </Row>
          <Row label="Light">
            <ColorField
              value={el.duotone[1]}
              onChange={(c) => update(el.id, { duotone: [el.duotone![0], c] }, `${el.id}:duotone`)}
            />
          </Row>
        </div>
      )}
      <Row label="Finish">
        <select
          value={el.finish?.kind ?? 'clean'}
          onChange={(e) => {
            const val = e.target.value;
            if (val === 'clean') {
              update(el.id, { finish: undefined }, `${el.id}:finish`);
            } else {
              update(
                el.id,
                { finish: { kind: val as Exclude<ImageElement['finish'], undefined>['kind'], seed: el.finish?.seed ?? 42 } },
                `${el.id}:finish`,
              );
            }
          }}
        >
          <option value="clean">Clean</option>
          <option value="grain">Grain</option>
          <option value="folds">Folds</option>
          <option value="paper_folds">Paper + Folds</option>
        </select>
      </Row>
      <Row label="Tape">
        <label>
          <input
            type="checkbox"
            checked={!!el.tape}
            onChange={(e) => {
              const ab = useDoc.getState().doc.artboard;
              const asset = useDoc.getState().doc.assets[el.assetId];
              update(el.id, { tape: e.target.checked ? tapeFor(el, asset, ab.width, Math.floor(Math.random() * 1e6)) : undefined }, `${el.id}:tape`);
            }}
            data-testid="image-tape"
          />{' '}
          Masking tape on two corners (never over a face)
        </label>
      </Row>
      <Row label="Zoom">
        <input
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={zoom}
          onChange={(e) => changeZoom(parseFloat(e.target.value))}
        />
      </Row>
      <div className="grid2">
        <Row label="Pan X">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            disabled={crop.w >= 0.999}
            value={panXPct}
            onChange={(e) => changePanX(Number(e.target.value))}
          />
        </Row>
        <Row label="Pan Y">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            disabled={crop.h >= 0.999}
            value={panYPct}
            onChange={(e) => changePanY(Number(e.target.value))}
          />
        </Row>
      </div>
      {el.crop && (
        <Row label="">
          <button
            type="button"
            onClick={() => update(el.id, { crop: undefined }, `${el.id}:crop`)}
            title="Reset to default cover crop"
          >
            Reset crop
          </button>
        </Row>
      )}
      <p className="hint">
        {Math.round(w)}×{Math.round(w * el.aspect)}px on artboard. Aspect ratio locked.
      </p>
    </section>
  );
}

export function Inspector() {
  const el = useSelected();
  return (
    <aside className="panel inspector">
      <ArtboardSection />
      {el && <CommonSection el={el} />}
      {el?.type === 'text' && <TextSection el={el} />}
      {el?.type === 'image' && <ImageSection el={el} />}
    </aside>
  );
}
