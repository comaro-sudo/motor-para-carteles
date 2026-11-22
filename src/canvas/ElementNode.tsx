import type Konva from 'konva';
import { useEffect, useRef, useState } from 'react';
import { Image as KImage, Text } from 'react-konva';
import { getImage, useAssetUrls } from '../lib/assets';
import { ensureFamily, useFonts } from '../lib/fonts';
import type { Artboard, FlyerElement, ImageElement, TextElement } from '../model/types';
import { useDoc } from '../store/docStore';
import { imageAttrs, isFiltered, outlinePad, textAttrs } from './attrs';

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
  const handlers = useHandlers(el, ab);
  const stretch = el.stretch && el.stretch > 0 ? el.stretch : 1;

  useEffect(() => {
    void ensureFamily(el.fontFamily);
  }, [el.fontFamily]);

  return (
    <Text
      // Remount when fonts finish loading so Konva re-measures the glyphs.
      key={version}
      {...textAttrs(el, ab)}
      {...handlers}
      name="element"
      onTransform={(e: KEvt) => {
        // Side handles: change wrap width instead of stretching glyphs further.
        const n = e.target as Konva.Text;
        if (Math.abs(n.scaleY() - 1) < 1e-6) {
          n.setAttrs({ width: Math.max(MIN_PX, n.width() * (n.scaleX() / stretch)), scaleX: stretch });
        }
      }}
      onTransformEnd={(e: KEvt) => {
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
  );
}

function ImageNode({ el, ab }: { el: ImageElement; ab: Artboard }) {
  const img = useAssetImage(el.assetId);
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
  }, [img, filtered, el.grayscale, el.contrast, el.duotone?.[0], el.duotone?.[1], el.tint?.color, el.tint?.key, el.saturation, el.luminance, el.levels?.black, el.levels?.white, el.levels?.gamma, el.outline?.width, el.outline?.opacity, el.outline?.color, el.finish?.kind, el.finish?.seed, w, el.aspect, el.crop]);

  return (
    <KImage
      ref={ref}
      {...imageAttrs(el, ab, img)}
      {...handlers}
      name="element"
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

export function ElementNode({ el, ab }: { el: FlyerElement; ab: Artboard }) {
  return el.type === 'text' ? <TextNode el={el} ab={ab} /> : <ImageNode el={el} ab={ab} />;
}
