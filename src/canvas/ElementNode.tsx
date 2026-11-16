import Konva from 'konva';
import { useEffect, useRef, useState } from 'react';
import { Image as KImage, Text } from 'react-konva';
import { ensureFamily, useFonts } from '../lib/fonts';
import { loadImageElement } from '../lib/images';
import type { Artboard, FlyerElement, ImageElement, TextElement } from '../model/types';
import { useDoc } from '../store/docStore';

type KEvt = Konva.KonvaEventObject<Event>;

const MIN_PX = 10;

function useHtmlImage(src: string) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let alive = true;
    if (!src) return setImg(null);
    loadImageElement(src).then((i) => alive && setImg(i), () => alive && setImg(null));
    return () => {
      alive = false;
    };
  }, [src]);
  return img;
}

function useCommon(el: FlyerElement, ab: Artboard) {
  const select = useDoc((s) => s.select);
  const updateElement = useDoc((s) => s.updateElement);
  return {
    id: el.id,
    x: el.x * ab.width,
    y: el.y * ab.height,
    rotation: el.rotation,
    opacity: el.opacity,
    visible: el.visible,
    draggable: !el.locked,
    onMouseDown: () => select(el.id),
    onTap: () => select(el.id),
    onDragEnd: (e: KEvt) => {
      const n = e.target;
      updateElement(el.id, { x: n.x() / ab.width, y: n.y() / ab.height });
    },
  };
}

function TextNode({ el, ab }: { el: TextElement; ab: Artboard }) {
  const version = useFonts((s) => s.version);
  const updateElement = useDoc((s) => s.updateElement);
  const common = useCommon(el, ab);
  const fontPx = el.fontSize * ab.width;

  useEffect(() => {
    void ensureFamily(el.fontFamily);
  }, [el.fontFamily]);

  return (
    <Text
      // Remount when fonts finish loading so Konva re-measures the glyphs.
      key={version}
      {...common}
      name="element"
      width={el.w * ab.width}
      text={el.text}
      fontSize={fontPx}
      fontFamily={el.fontFamily}
      fontStyle={`${el.italic ? 'italic ' : ''}${el.fontWeight}`}
      fill={el.fill}
      align={el.align}
      lineHeight={el.lineHeight}
      letterSpacing={el.letterSpacing * fontPx}
      stroke={el.strokeWidth > 0 ? el.stroke : undefined}
      strokeWidth={el.strokeWidth * fontPx}
      fillAfterStrokeEnabled
      onTransform={(e: KEvt) => {
        // Side handles: change wrap width instead of stretching glyphs.
        const n = e.target as Konva.Text;
        if (Math.abs(n.scaleY() - 1) < 1e-6) {
          n.setAttrs({ width: Math.max(MIN_PX, n.width() * n.scaleX()), scaleX: 1 });
        }
      }}
      onTransformEnd={(e: KEvt) => {
        const n = e.target as Konva.Text;
        const sx = n.scaleX();
        const sy = n.scaleY();
        n.setAttrs({ scaleX: 1, scaleY: 1 });
        const patch: Partial<TextElement> = {
          x: n.x() / ab.width,
          y: n.y() / ab.height,
          w: Math.max(MIN_PX, n.width() * sx) / ab.width,
          rotation: n.rotation(),
        };
        if (Math.abs(sy - 1) > 1e-6) patch.fontSize = el.fontSize * sy;
        updateElement(el.id, patch);
      }}
    />
  );
}

function ImageNode({ el, ab }: { el: ImageElement; ab: Artboard }) {
  const src = useDoc((s) => s.doc.assets[el.assetId]?.src ?? '');
  const img = useHtmlImage(src);
  const updateElement = useDoc((s) => s.updateElement);
  const common = useCommon(el, ab);
  const w = el.w * ab.width;
  const ref = useRef<Konva.Image>(null);
  const filtered = !!el.grayscale || !!el.contrast;

  // Konva filters only apply to cached nodes; re-cache whenever pixels or size change.
  useEffect(() => {
    const n = ref.current;
    if (!n || !img) return;
    if (filtered) n.cache();
    else n.clearCache();
    n.getLayer()?.batchDraw();
  }, [img, filtered, el.grayscale, el.contrast, w, el.aspect]);

  return (
    <KImage
      ref={ref}
      {...common}
      filters={filtered ? imageFilters(el) : []}
      contrast={el.contrast ?? 0}
      name="element"
      image={img ?? undefined}
      width={w}
      height={w * el.aspect}
      onTransformEnd={(e: KEvt) => {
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
  );
}

function imageFilters(el: ImageElement) {
  const f = [];
  if (el.grayscale) f.push(Konva.Filters.Grayscale);
  if (el.contrast) f.push(Konva.Filters.Contrast);
  return f;
}

export function ElementNode({ el, ab }: { el: FlyerElement; ab: Artboard }) {
  return el.type === 'text' ? <TextNode el={el} ab={ab} /> : <ImageNode el={el} ab={ab} />;
}
