import type Konva from 'konva';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Group, Layer, Rect, Stage, Text, Transformer } from 'react-konva';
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
  const zoom = Math.max(0.01, Math.min((size.width - PAD * 2) / ab.width, (size.height - PAD * 2) / ab.height));
  const offX = (size.width - ab.width * zoom) / 2;
  const offY = (size.height - ab.height * zoom) / 2;

  const selected = doc.elements.find((e) => e.id === selectedId);

  // Attach the transformer to the selected node (re-run when nodes remount).
  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const node =
      selected && !selected.locked && selected.visible ? groupRef.current?.findOne(`#${selected.id}`) : undefined;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selected, fontsVersion, doc]);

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
      onDragOver={(e) => {
        e.preventDefault();
        setDropActive(true);
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={onDrop}
    >
      {size.width > 0 && (
        <Stage
          width={size.width}
          height={size.height}
          onMouseDown={(e) => {
            if (e.target === e.target.getStage()) select(null);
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
              <Rect width={ab.width} height={ab.height} fill={ab.background} onMouseDown={() => select(null)} />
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
            <Transformer
              ref={trRef}
              rotateEnabled
              keepRatio
              flipEnabled={false}
              enabledAnchors={selected?.type === 'text' ? TEXT_ANCHORS : IMAGE_ANCHORS}
              anchorSize={9}
              borderStroke="#a78bfa"
              anchorStroke="#a78bfa"
              rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
              boundBoxFunc={(oldBox, newBox) => (newBox.width < 8 || newBox.height < 8 ? oldBox : newBox)}
            />
          </Layer>
        </Stage>
      )}
      <div className="zoom-badge">
        {ab.width}×{ab.height}px · {Math.round(zoom * 100)}%
      </div>
    </div>
  );
}
