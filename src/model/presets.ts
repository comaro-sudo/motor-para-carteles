import type { Artboard, Insets } from './types';

export interface Preset {
  id: string;
  label: string;
  group: 'Social' | 'Print';
  trimW: number; // px
  trimH: number;
  bleed: number; // px per side
  safe: Insets; // px from trim edge
}

const DPI = 300;
const mm = (v: number) => Math.round((v / 25.4) * DPI);
const inch = (v: number) => Math.round(v * DPI);
const all = (v: number): Insets => ({ top: v, right: v, bottom: v, left: v });

export const PRESETS: Preset[] = [
  { id: 'ig-3x4', label: 'Instagram 3:4 — 1080×1440', group: 'Social', trimW: 1080, trimH: 1440, bleed: 0, safe: all(54) },
  { id: 'portrait-9x16', label: '9:16 — 1080×1920', group: 'Social', trimW: 1080, trimH: 1920, bleed: 0, safe: { top: 240, right: 130, bottom: 440, left: 54 } },
  { id: 'ig-portrait', label: 'Instagram 4:5 — 1080×1350', group: 'Social', trimW: 1080, trimH: 1350, bleed: 0, safe: all(54) },
  { id: 'story', label: 'Story / TikTok 9:16 — 1080×1920', group: 'Social', trimW: 1080, trimH: 1920, bleed: 0, safe: { top: 250, right: 54, bottom: 250, left: 54 } },
  { id: 'square', label: 'Square 1:1 — 1080×1080', group: 'Social', trimW: 1080, trimH: 1080, bleed: 0, safe: all(54) },
  { id: 'fb-event', label: 'Facebook Event 1.91:1 — 1920×1005', group: 'Social', trimW: 1920, trimH: 1005, bleed: 0, safe: all(60) },
  { id: 'a5', label: 'A5 Handbill — 148×210 mm + 3 mm bleed', group: 'Print', trimW: mm(148), trimH: mm(210), bleed: mm(3), safe: all(mm(5)) },
  { id: 'half-letter', label: 'Half-Letter — 5.5×8.5″ + 0.125″ bleed', group: 'Print', trimW: inch(5.5), trimH: inch(8.5), bleed: inch(0.125), safe: all(inch(0.1875)) },
  { id: 'tabloid', label: 'Poster 11×17″ + 0.125″ bleed', group: 'Print', trimW: inch(11), trimH: inch(17), bleed: inch(0.125), safe: all(inch(0.25)) },
];

export const DEFAULT_PRESET_ID = 'ig-3x4';

export function getPreset(id: string): Preset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS.find((p) => p.id === DEFAULT_PRESET_ID)!;
}

export function artboardFromPreset(id: string, background = '#111111'): Artboard {
  const p = getPreset(id);
  return {
    presetId: p.id,
    width: p.trimW + 2 * p.bleed,
    height: p.trimH + 2 * p.bleed,
    bleed: p.bleed,
    safe: { ...p.safe },
    background,
  };
}
