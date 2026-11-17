/**
 * How many lines a text wraps to in a box, the way Konva wraps it: greedy, word by word
 * (a word wider than the box is broken across lines). Width/box-width rounded up is not
 * enough: a long lineup can need one more line than that, and the next block then overlaps.
 */
export type MeasureWidth = (text: string) => number; // width at 1px font size, tracking included

export function wrapCount(text: string, width1px: MeasureWidth, px: number, boxW: number): number {
  let n = 0;
  const space = width1px(' ') * px;
  for (const para of text.split('\n')) {
    const words = para.split(' ').filter((x) => x.length);
    if (!words.length) {
      n++;
      continue;
    }
    let lines = 1;
    let lineW = 0;
    for (const word of words) {
      const ww = width1px(word) * px;
      if (lineW === 0) {
        if (ww > boxW + 1e-6) {
          const k = Math.ceil(ww / boxW - 1e-6);
          lines += k - 1;
          lineW = ww - (k - 1) * boxW;
        } else lineW = ww;
      } else if (lineW + space + ww <= boxW + 1e-6) {
        lineW += space + ww;
      } else {
        lines++;
        lineW = Math.min(ww, boxW);
      }
    }
    n += lines;
  }
  return n;
}
