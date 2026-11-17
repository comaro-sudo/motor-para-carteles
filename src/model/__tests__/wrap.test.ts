import { describe, expect, it } from 'vitest';
import { monoStyle } from '../generator';
import { wrapCount } from '../wrap';
import type { Style } from '../types';

// Every character 1 unit wide at 1px.
const mono = (t: string) => t.length;

describe('wrapCount', () => {
  it('wraps word by word, like Konva', () => {
    // "aaaa bbbb" (9) fits, "cccc" goes to line 2.
    expect(wrapCount('aaaa bbbb cccc', mono, 1, 10)).toBe(2);
    // 3 words of 6 in a box of 10: 20/10 = 2 by width, 3 by words (the house lineup overlap).
    expect(wrapCount('aaaaaa bbbbbb cccccc', mono, 1, 10)).toBe(3);
  });
  it('counts explicit line breaks and breaks over-long words', () => {
    expect(wrapCount('ab\ncd', mono, 1, 10)).toBe(2);
    expect(wrapCount('aaaaaaaaaaaaaaaaaaaaaaaaa', mono, 1, 10)).toBe(3);
  });
});

describe('monoStyle', () => {
  const base: Style = {
    treatment: 'bw',
    placement: 'inset',
    bg: '#d98b55',
    fg: '#111111',
    accent: '#7181f4',
    duotone: ['#000000', '#ffffff'],
    fontPairId: 'x',
    align: 'center',
    density: 'full',
  };
  it('black and white turns the whole palette grey', () => {
    const s = monoStyle(base);
    expect(s.bg).toBe('#ffffff');
    for (const c of [s.bg, s.fg, s.accent]) {
      const [r, g, b] = [1, 3, 5].map((i) => c.slice(i, i + 2));
      expect(r === g && g === b).toBe(true);
    }
    expect(monoStyle({ ...base, bg: '#0d1026' }).bg).toBe('#000000');
  });
  it('leaves other treatments alone', () => {
    expect(monoStyle({ ...base, treatment: 'color' })).toEqual({ ...base, treatment: 'color' });
  });
});
