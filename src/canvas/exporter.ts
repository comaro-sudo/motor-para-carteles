import Konva from 'konva';

/** The on-screen artboard group, registered by FlyerStage. */
export const artboardNode: { current: Konva.Group | null } = { current: null };

/**
 * Renders the artboard at its true pixel size (1 artboard px = 1 output px),
 * independent of the on-screen zoom. Guides and selection live on other
 * layers and are never included.
 */
export async function renderArtboardPng(width: number, height: number): Promise<Blob> {
  const group = artboardNode.current;
  if (!group) throw new Error('Canvas not ready');

  const container = document.createElement('div');
  const stage = new Konva.Stage({ container, width, height });
  try {
    const layer = new Konva.Layer();
    stage.add(layer);
    const clone = group.clone({ x: 0, y: 0, scaleX: 1, scaleY: 1 }) as Konva.Group;
    layer.add(clone);
    // Caches are not cloned; filtered images must be re-cached to render their filters.
    clone.find('Image').forEach((n) => {
      if (n.filters()?.length) n.cache();
    });
    layer.draw();
    const blob = (await stage.toBlob({ pixelRatio: 1, mimeType: 'image/png' })) as Blob | null;
    if (!blob) throw new Error('PNG encoding failed');
    return blob;
  } finally {
    stage.destroy();
  }
}
