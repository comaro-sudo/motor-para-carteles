import type { Measure } from '../model/showLayout';

let ctx: CanvasRenderingContext2D | null = null;

/** Width of `text` at 1px font size, using the browser's loaded fonts. */
export const measureText: Measure = (text, family, weight, italic) => {
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return text.length * 0.6;
  ctx.font = `${italic ? 'italic ' : ''}${weight} 100px "${family}", sans-serif`;
  return ctx.measureText(text).width / 100;
};
