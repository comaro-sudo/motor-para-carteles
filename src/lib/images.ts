export interface LoadedImage {
  src: string;
  aspect: number;
  name: string;
}

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = src;
  });
}

export async function readImageFile(file: File): Promise<LoadedImage> {
  const src = await readAsDataUrl(file);
  const img = await loadImageElement(src);
  // SVGs without width/height report 0×0.
  const w = img.naturalWidth || 300;
  const h = img.naturalHeight || 300;
  return { src, aspect: h / w, name: file.name.replace(/\.[^.]+$/, '') };
}

export const isImageFile = (f: File) => f.type.startsWith('image/');
