import type Konva from 'konva';
import { useEffect, useRef, useState } from 'react';
import { Image as KImage, Text, Shape, TextPath } from 'react-konva';
import { getImage, useAssetUrls } from '../lib/assets';
import { runWasmSnap } from '../lib/imagingWasm';
import { ensureFamily, useFonts } from '../lib/fonts';
import type { Artboard, FlyerElement, ImageElement, TextElement } from '../model/types';
import { useDoc } from '../store/docStore';
import { useUi } from '../store/uiStore';
import { snap, snapTargets } from '../model/snap';
import { imageAttrs, isFiltered, outlinePad, textAttrs, labelAttrs, textPathAttrs, tapeAttrs } from './attrs';

type KEvt = Konva.KonvaEventObject<Event>;

const MIN_PX = 10;

/** Decoded image for an asset; re-resolves when its pixels arrive. */
function useAssetImage(assetId: string) {
  const url = useAssetUrls((s) => s.urls[assetId]);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let alive = true;
    if (!url) {
      setImg(null);
      return;
    }
    getImage(assetId).then(
      (i) => alive && setImg(i),
      () => alive && setImg(null),
    );
    return () => {
      alive = false;
    };
  }, [assetId, url]);
  return img;
}

function useHandlers(el: FlyerElement, ab: Artboard) {
  const select = useDoc((s) => s.select);
  const updateElement = useDoc((s) => s.updateElement);
  return {
    draggable: !el.locked,
    onMouseDown: (e: Konva.KonvaEventObject<MouseEvent>) => {
      const { selectedIds } = useDoc.getState();
      // Shift-click adds/removes; a click on a layer that is already part of a multi-selection keeps it (to drag them all).
      if (e.evt.shiftKey) select(el.id, true);
      else if (!(selectedIds.length > 1 && selectedIds.includes(el.id))) select(el.id);
    },
    onTap: () => select(el.id),
    onDragMove: (e: KEvt) => {
      const n = e.target;
      const { selectedIds, doc } = useDoc.getState();
      // Snapping only for a single layer (Alt turns it off).
      if (selectedIds.length > 1 || (e.evt as MouseEvent).altKey) return useUi.getState().setGuides({ xs: [], ys: [] });
      const parent = n.getParent()!;
      const r = n.getClientRect({ relativeTo: parent as unknown as Konva.Container });
      const others = parent
        .find('.element')
        .filter((o) => o !== n && o.visible())
        .map((o) => o.getClientRect({ relativeTo: parent as unknown as Konva.Container }))
        // A full-bleed photo would make every edge "snap"; skip layers covering most of the artboard.
        .filter((o) => o.width * o.height < doc.artboard.width * doc.artboard.height * 0.6)
        .map((o) => ({ x: o.x, y: o.y, w: o.width, h: o.height }));
      const scale = n.getAbsoluteScale().x / (n.scaleX() || 1);
      const moving = { x: r.x, y: r.y, w: r.width, h: r.height };
      const threshold = 6 / (scale || 1);
      const s = runWasmSnap(doc.artboard, moving, others, threshold) ?? snap(moving, snapTargets(doc.artboard, others), threshold);
      if (s.dx || s.dy) n.position({ x: n.x() + s.dx, y: n.y() + s.dy });
      useUi.getState().setGuides({ xs: s.guidesX, ys: s.guidesY });
    },
    onDragEnd: (e: KEvt) => {
      useUi.getState().setGuides({ xs: [], ys: [] });
      const n = e.target;
      const { selectedIds, moveMany } = useDoc.getState();
      if (selectedIds.length > 1 && selectedIds.includes(el.id)) {
        // The transformer moved the other selected layers along: save every position in one undo step.
        const layer = n.getLayer()!;
        const moves = selectedIds.flatMap((id) => {
          const node = layer.findOne(`#${id}`);
          return node ? [{ id, x: node.x() / ab.width, y: node.y() / ab.height }] : [];
        });
        return moveMany(moves);
      }
      updateElement(el.id, { x: n.x() / ab.width, y: n.y() / ab.height });
    },
  };
}

function TextNode({ el, ab }: { el: TextElement; ab: Artboard }) {
  const version = useFonts((s) => s.version);
  const updateElement = useDoc((s) => s.updateElement);
  const handlers = useHandlers(el, ab);
  const stretch = el.stretch && el.stretch > 0 ? el.stretch : 1;

  useEffect(() => {
    void ensureFamily(el.fontFamily);
  }, [el.fontFamily]);

  const label = labelAttrs(el, ab);
  if (el.arc)
    return (
      <>
        {label && <Shape {...label} />}
        <TextPath key={version} {...textPathAttrs(el, ab)} {...handlers} name="element" />
      </>
    );
  return (
    <>
    {label && <Shape {...label} />}
    <Text
      // Remount when fonts finish loading so Konva re-measures the glyphs.
      key={version}
      {...textAttrs(el, ab)}
      {...handlers}
      name="element"
      onDblClick={() => { if (!el.locked) useUi.getState().setEditingTextId(el.id); }}
      onDblTap={() => { if (!el.locked) useUi.getState().setEditingTextId(el.id); }}
      onTransform={(e: KEvt) => {
        if (useDoc.getState().selectedIds.length > 1) return;
        // Side handles: change wrap width instead of stretching glyphs further.
        const n = e.target as Konva.Text;
        if (Math.abs(n.scaleY() - 1) < 1e-6) {
          n.setAttrs({ width: Math.max(MIN_PX, n.width() * (n.scaleX() / stretch)), scaleX: stretch });
        }
      }}
      onTransformEnd={(e: KEvt) => {
        if (useDoc.getState().selectedIds.length > 1) return;
        const n = e.target as Konva.Text;
        const sx = n.scaleX() / stretch;
        const sy = n.scaleY();
        n.setAttrs({ scaleX: stretch, scaleY: 1 });
        const patch: Partial<TextElement> = {
          x: n.x() / ab.width,
          y: n.y() / ab.height,
          w: Math.max(MIN_PX, n.width() * sx * stretch) / ab.width,
          rotation: n.rotation(),
        };
        if (Math.abs(sy - 1) > 1e-6) patch.fontSize = el.fontSize * sy;
        updateElement(el.id, patch);
      }}
    />
    </>
  );
}

function ImageNode({ el, ab }: { el: ImageElement; ab: Artboard }) {
  const img = useAssetImage(el.assetId);
  const mask = useAssetImage(el.cutout?.maskId ?? '');
  const updateElement = useDoc((s) => s.updateElement);
  const handlers = useHandlers(el, ab);
  const ref = useRef<Konva.Image>(null);
  const filtered = isFiltered(el);
  const w = el.w * ab.width;

  // Konva filters only apply to cached nodes; re-cache whenever pixels, size or filters change.
  useEffect(() => {
    const n = ref.current;
    if (!n || !img) return;
    if (filtered) n.cache({ offset: outlinePad(el, ab) });
    else n.clearCache();
    n.getLayer()?.batchDraw();
  }, [img, filtered, el.grayscale, el.contrast, el.duotone?.[0], el.duotone?.[1], el.tint?.color, el.tint?.key, el.saturation, el.luminance, el.levels?.black, el.levels?.white, el.levels?.gamma, el.outline?.width, el.outline?.opacity, el.outline?.color, el.finish?.kind, el.finish?.seed, el.cutout?.maskId, mask, w, el.aspect, el.crop]);

  const tape = tapeAttrs(el, ab);
  return (
    <>
    <KImage
      ref={ref}
      {...imageAttrs(el, ab, img, mask)}
      {...handlers}
      name="element"
      onTransformEnd={(e: KEvt) => {
        if (useDoc.getState().selectedIds.length > 1) return;
        const n = e.target as Konva.Image;
        const s = n.scaleX();
        n.scaleX(1);
        n.scaleY(1);
        updateElement(el.id, {
          x: n.x() / ab.width,
          y: n.y() / ab.height,
          w: Math.max(MIN_PX, n.width() * s) / ab.width,
          rotation: n.rotation(),
        });
      }}
    />
    {tape && <Shape {...tape} />}
    </>
  );
}

export function ElementNode({ el, ab }: { el: FlyerElement; ab: Artboard }) {
  return el.type === 'text' ? <TextNode el={el} ab={ab} /> : <ImageNode el={el} ab={ab} />;
}
