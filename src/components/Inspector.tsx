import { familyWeights, useFonts } from '../lib/fonts';
import { PRESETS } from '../model/presets';
import type { FlyerElement, ImageElement, Role, TextElement } from '../model/types';
import { useDoc, useSelected } from '../store/docStore';
import { useUi } from '../store/uiStore';
import { faceOverlaps } from '../model/faceLayout';
import { measureText } from '../lib/measure';
import { ColorField, NumberField, Row } from './fields';
import { FontPicker } from './FontPicker';

const ROLES: Role[] = ['free', 'headliner', 'support', 'opener', 'meta'];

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
        <ColorField value={ab.background} onChange={(v) => updateArtboard({ background: v }, 'ab:bg')} />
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
      </div>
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
