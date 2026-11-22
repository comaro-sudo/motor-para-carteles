import type Konva from 'konva';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Group, Layer, Line, Rect, Stage, Text, Transformer } from 'react-konva';
import { useFonts } from '../lib/fonts';
import { importImageFile, isImageFile } from '../lib/assets';
import { useDoc } from '../store/docStore';
import { useUi } from '../store/uiStore';
import { boxToFace, faceBoxes, facesOnFlyer } from '../model/faceLayout';
import { actions } from '../lib/actions';
import { useProject } from '../store/projectStore';
import { ElementNode } from './ElementNode';

const PAD = 40;
const TEXT_ANCHORS = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'middle-left', 'middle-right'];
const IMAGE_ANCHORS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.floor(width), height: Math.floor(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export function FlyerStage() {
  const doc = useDoc((s) => s.doc);
  const selectedId = useDoc((s) => s.selectedId);
  const selectedIds = useDoc((s) => s.selectedIds);
  const view = useUi((s) => s.view);
  const guides = useUi((s) => s.guides);
  const editingTextId = useUi((s) => s.editingTextId);
  const [textDraft, setTextDraft] = useState('');
  const [space, setSpace] = useState(false);
  const pan = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; x1: number; y1: number; additive: boolean } | null>(null);
  const select = useDoc((s) => s.select);
  const addImage = useDoc((s) => s.addImage);
  const fontsVersion = useFonts((s) => s.version);
  const showFaces = useUi((s) => s.showFaces);
  const faceMode = useUi((s) => s.faceMode);
  // Face-marking drag, in artboard px.
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const groupRef = useRef<Konva.Group>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const [dropActive, setDropActive] = useState(false);

  const ab = doc.artboard;
  const fit = Math.max(0.01, Math.min((size.width - PAD * 2) / ab.width, (size.height - PAD * 2) / ab.height));
  const zoom = fit * view.zoom;
  const offX = (size.width - ab.width * zoom) / 2 + view.panX;
  const offY = (size.height - ab.height * zoom) / 2 + view.panY;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      const next = Math.min(12, Math.max(0.25, view.zoom * Math.exp(-e.deltaY * 0.002)));
      const nextZoom = fit * next;
      useUi.getState().setView({ zoom: next, panX: x - (x - offX) / zoom * nextZoom - (size.width - ab.width * nextZoom) / 2, panY: y - (y - offY) / zoom * nextZoom - (size.height - ab.height * nextZoom) / 2 });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [view, size, ab.width, ab.height, fit, zoom, offX, offY]);

  const selected = doc.elements.find((e) => e.id === selectedId);
  const editingText = doc.elements.find((e) => e.id === editingTextId && e.type === 'text');
  useEffect(() => {
    setTextDraft(editingText?.type === 'text' ? editingText.text : '');
  }, [editingTextId]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) { e.preventDefault(); setSpace(true); }
    };
    const up = () => { setSpace(false); pan.current = null; };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', up); };
  }, []);
  const finishText = (save: boolean) => {
    if (save && editingText?.type === 'text' && textDraft !== editingText.text) useDoc.getState().updateElement(editingText.id, { text: textDraft });
    useUi.getState().setEditingTextId(null);
  };

  // Attach the transformer to the selected node (re-run when nodes remount).
  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const nodes = doc.elements.filter((e) => selectedIds.includes(e.id) && !e.locked && e.visible).flatMap((e) => {
      const node = groupRef.current?.findOne(`#${e.id}`); return node ? [node] : [];
    });
    tr.nodes(editingTextId ? [] : nodes);
    tr.getLayer()?.batchDraw();
  }, [selectedIds, fontsVersion, doc, editingTextId]);

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    const files = [...e.dataTransfer.files].filter(isImageFile);
    const rect = containerRef.current!.getBoundingClientRect();
    const px = (e.clientX - rect.left - offX) / zoom;
    const py = (e.clientY - rect.top - offY) / zoom;
    for (const [i, file] of files.entries()) {
      try {
        const asset = await importImageFile(file);
        const w = 0.5;
        const hFrac = (w * ab.width * asset.aspect) / ab.height;
        addImage(asset, {
          w,
          x: px / ab.width - w / 2 + i * 0.02,
          y: py / ab.height - hFrac / 2 + i * 0.02,
        });
      } catch (err) {
        console.error(err);
      }
    }
  };

  // Guides, in artboard px.
  const b = ab.bleed;
  const trimW = ab.width - 2 * b;
  const trimH = ab.height - 2 * b;
  const hair = 1 / zoom;
  const dash = [6 / zoom, 4 / zoom];

  return (
    <div
      ref={containerRef}
      className={`stage-wrap${dropActive ? ' drop-active' : ''}`}
      data-view-zoom={view.zoom}
      data-view-pan-x={view.panX}
      data-view-pan-y={view.panY}
      onDragOver={(e) => {
        e.preventDefault();
        setDropActive(true);
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={onDrop}
      onMouseDownCapture={(e) => {
        if (space || e.button === 1) {
          e.preventDefault(); e.stopPropagation();
          pan.current = { x: e.clientX, y: e.clientY, panX: view.panX, panY: view.panY };
        }
      }}
      onMouseMove={(e) => {
        if (pan.current) useUi.getState().setView({ panX: pan.current.panX + e.clientX - pan.current.x, panY: pan.current.panY + e.clientY - pan.current.y });
      }}
      onMouseUp={() => { pan.current = null; }}
      onMouseLeave={() => { pan.current = null; setMarquee(null); }}
    >
      {size.width > 0 && (
        <Stage
          width={size.width}
          height={size.height}
          onMouseDown={(e) => {
            if (faceMode || space || e.evt.button !== 0) return;
            if (e.target === e.target.getStage() || e.target.name() === 'artboard-background' || e.evt.shiftKey && !e.target.name().includes('element')) {
              const p = e.target.getStage()!.getPointerPosition()!;
              setMarquee({ x: p.x, y: p.y, x1: p.x, y1: p.y, additive: e.evt.shiftKey });
              if (!e.evt.shiftKey) select(null);
            }
          }}
          onMouseMove={(e) => { if (marquee) { const p = e.target.getStage()!.getPointerPosition()!; setMarquee({ ...marquee, x1: p.x, y1: p.y }); } }}
          onMouseUp={() => {
            if (!marquee) return;
            const x = Math.min(marquee.x, marquee.x1), y = Math.min(marquee.y, marquee.y1);
            const w = Math.abs(marquee.x1 - marquee.x), h = Math.abs(marquee.y1 - marquee.y);
            if (w > 3 && h > 3) {
              const ids = doc.elements.filter((el) => !el.locked && el.visible).flatMap((el) => {
                const r = groupRef.current?.findOne(`#${el.id}`)?.getClientRect();
                return r && r.x >= x && r.y >= y && r.x + r.width <= x + w && r.y + r.height <= y + h ? [el.id] : [];
              });
              useDoc.getState().selectMany([...new Set([...(marquee.additive ? selectedIds : []), ...ids])]);
            }
            setMarquee(null);
          }}
        >
          <Layer>
            <Group
              ref={groupRef}
              x={offX}
              y={offY}
              scaleX={zoom}
              scaleY={zoom}
              clipX={0}
              clipY={0}
              clipWidth={ab.width}
              clipHeight={ab.height}
            >
              <Rect name="artboard-background" width={ab.width} height={ab.height} fill={ab.background} />
              {doc.elements.map((el) => (
                <ElementNode key={el.id} el={el} ab={ab} />
              ))}
            </Group>
          </Layer>

          {faceMode && (
            // Mark faces: drag a box over a missed face; ✕ removes one (the photo's face list, all flyers follow).
            <Layer>
              <Group x={offX} y={offY} scaleX={zoom} scaleY={zoom}>
                <Rect
                  width={ab.width}
                  height={ab.height}
                  fill="rgba(0,0,0,0.01)"
                  data-testid="face-canvas"
                  onMouseDown={(e) => {
                    const p = e.target.getStage()!.getPointerPosition()!;
                    const x = (p.x - offX) / zoom;
                    const y = (p.y - offY) / zoom;
                    setDrag({ x0: x, y0: y, x1: x, y1: y });
                  }}
                  onMouseMove={(e) => {
                    if (!drag) return;
                    const p = e.target.getStage()!.getPointerPosition()!;
                    setDrag({ ...drag, x1: (p.x - offX) / zoom, y1: (p.y - offY) / zoom });
                  }}
                  onMouseUp={() => {
                    if (!drag) return;
                    const box = { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
                    setDrag(null);
                    if (box.w < 12 || box.h < 12) return;
                    const hit = boxToFace({ ...doc, assets: { ...useProject.getState().assets, ...doc.assets } }, box);
                    if (!hit) return;
                    const faces = useProject.getState().assets[hit.assetId]?.analysis?.faces ?? [];
                    void actions.setFaces(hit.assetId, [...faces, hit.face]);
                  }}
                />
                {drag && (
                  <Rect x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)} width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)} stroke="#facc15" strokeWidth={2 / zoom} listening={false} />
                )}
                {faceBoxes({ ...doc, assets: { ...useProject.getState().assets, ...doc.assets } }).map((f) => (
                  <Group key={`${f.assetId}:${f.index}`}>
                    <Rect x={f.rect.x} y={f.rect.y} width={f.rect.w} height={f.rect.h} stroke="#a3e635" strokeWidth={2 / zoom} listening={false} />
                    <Rect
                      x={f.rect.x + f.rect.w - 22 / zoom}
                      y={f.rect.y}
                      width={22 / zoom}
                      height={22 / zoom}
                      fill="#dc2626"
                      cornerRadius={4 / zoom}
                      name="face-remove"
                      onClick={() => {
                        const faces = useProject.getState().assets[f.assetId]?.analysis?.faces ?? [];
                        void actions.setFaces(f.assetId, faces.filter((_, i) => i !== f.index));
                      }}
                    />
                    <Text x={f.rect.x + f.rect.w - 22 / zoom} y={f.rect.y + 3 / zoom} width={22 / zoom} align="center" text="✕" fontSize={15 / zoom} fill="#ffffff" listening={false} />
                  </Group>
                ))}
              </Group>
            </Layer>
          )}

          <Layer listening={false}>
            <Group x={offX} y={offY} scaleX={zoom} scaleY={zoom}>
              {guides.xs.map((x) => <Line key={`x${x}`} points={[x, 0, x, ab.height]} stroke="#f472b6" strokeWidth={hair} />)}
              {guides.ys.map((y) => <Line key={`y${y}`} points={[0, y, ab.width, y]} stroke="#f472b6" strokeWidth={hair} />)}
              {showFaces &&
                !faceMode &&
                facesOnFlyer(doc).map((r, i) => (
                  <Rect key={`face${i}`} x={r.x} y={r.y} width={r.w} height={r.h} stroke="#a3e635" strokeWidth={2 / zoom} dash={[8 / zoom, 5 / zoom]} cornerRadius={6 / zoom} />
                ))}
              <Rect width={ab.width} height={ab.height} stroke="#555" strokeWidth={hair} />
              {b > 0 && (
                <Rect x={b} y={b} width={trimW} height={trimH} stroke="#ff3b5c" strokeWidth={hair} dash={dash} />
              )}
              <Rect
                x={b + ab.safe.left}
                y={b + ab.safe.top}
                width={trimW - ab.safe.left - ab.safe.right}
                height={trimH - ab.safe.top - ab.safe.bottom}
                stroke="#22d3ee"
                strokeWidth={hair}
                dash={dash}
                opacity={0.7}
              />
            </Group>
          </Layer>

          <Layer>
            {marquee && <Rect x={Math.min(marquee.x, marquee.x1)} y={Math.min(marquee.y, marquee.y1)} width={Math.abs(marquee.x1 - marquee.x)} height={Math.abs(marquee.y1 - marquee.y)} fill="#a78bfa22" stroke="#a78bfa" listening={false} />}
            <Transformer
              ref={trRef}
              rotateEnabled
              keepRatio
              flipEnabled={false}
              enabledAnchors={selectedIds.length === 1 && selected?.type === 'text' ? TEXT_ANCHORS : IMAGE_ANCHORS}
              onTransformEnd={() => {
                if (selectedIds.length < 2) return;
                const state = useDoc.getState();
                const elements = state.doc.elements.map((el) => {
                  if (!selectedIds.includes(el.id) || el.locked || !el.visible) return el;
                  const node = groupRef.current?.findOne(`#${el.id}`);
                  if (!node) return el;
                  const stretch = el.type === 'text' ? el.stretch || 1 : 1;
                  const sx = node.scaleX() / stretch, sy = node.scaleY();
                  const position = { x: node.x() / ab.width, y: node.y() / ab.height, rotation: node.rotation() };
                  node.scale({ x: stretch, y: 1 });
                  return el.type === 'text'
                    ? { ...el, ...position, w: el.w * sx, fontSize: el.fontSize * sy }
                    : { ...el, ...position, w: el.w * sx };
                });
                state.apply({ ...state.doc, elements });
              }}
              anchorSize={9}
              borderStroke="#a78bfa"
              anchorStroke="#a78bfa"
              rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
              boundBoxFunc={(oldBox, newBox) => (newBox.width < 8 || newBox.height < 8 ? oldBox : newBox)}
            />
          </Layer>
        </Stage>
      )}
      {editingText?.type === 'text' && <textarea
        autoFocus data-testid="canvas-text-editor" value={textDraft} onChange={(e) => setTextDraft(e.target.value)}
        onBlur={() => finishText(true)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); finishText(false); } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finishText(true); } }}
        style={{ position: 'absolute', left: offX + editingText.x * ab.width * zoom, top: offY + editingText.y * ab.height * zoom, width: Math.max(80, editingText.w * ab.width * zoom), minHeight: 60, fontFamily: editingText.fontFamily, fontSize: Math.max(12, editingText.fontSize * ab.width * zoom), color: editingText.fill, transform: `rotate(${editingText.rotation}deg)`, transformOrigin: 'top left', zIndex: 5 }}
      />}
      <div className="zoom-badge">
        {ab.width}×{ab.height}px · {Math.round(zoom * 100)}%
        <button onClick={() => useUi.getState().setView({ zoom: 1, panX: 0, panY: 0 })} style={{ pointerEvents: 'auto', marginLeft: 8 }}>Fit</button>
      </div>
    </div>
  );
}
