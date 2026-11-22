/**
 * Snapping for the editor (todo Phase 1): while a layer is dragged, its left/centre/right and
 * top/middle/bottom snap to the artboard's edges and centre, the safe area, and other layers' edges
 * and centres, within a threshold. Pure, unit-tested.
 */
import type { Rect } from './faceLayout';
import type { Artboard } from './types';

export interface SnapTargets {
  /** x positions (artboard px) to snap vertical edges/centres to. */
  xs: number[];
  /** y positions. */
  ys: number[];
}

export interface Snapped {
  dx: number;
  dy: number;
  /** Guide lines to draw: vertical at x, horizontal at y. */
  guidesX: number[];
  guidesY: number[];
}

/** Snap lines from the artboard (edges, centre, safe area) and the other layers' boxes. */
export function snapTargets(ab: Artboard, others: Rect[]): SnapTargets {
  const b = ab.bleed;
  const xs = [b, ab.width / 2, ab.width - b, b + ab.safe.left, ab.width - b - ab.safe.right];
  const ys = [b, ab.height / 2, ab.height - b, b + ab.safe.top, ab.height - b - ab.safe.bottom];
  for (const r of others) {
    xs.push(r.x, r.x + r.w / 2, r.x + r.w);
    ys.push(r.y, r.y + r.h / 2, r.y + r.h);
  }
  return { xs, ys };
}

/**
 * The smallest move (≤ threshold on each axis) that lines up one of the moving box's edges or
 * centre with a target. Axes snap independently; no snap → 0 and no guide.
 */
export function snap(moving: Rect, t: SnapTargets, threshold: number): Snapped {
  const best = (edges: number[], targets: number[]) => {
    let d = Infinity;
    let at: number | null = null;
    for (const e of edges)
      for (const v of targets) {
        const diff = v - e;
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(d)) {
          d = diff;
          at = v;
        }
      }
    return at === null ? { d: 0, at: [] as number[] } : { d, at: [at] };
  };
  const x = best([moving.x, moving.x + moving.w / 2, moving.x + moving.w], t.xs);
  const y = best([moving.y, moving.y + moving.h / 2, moving.y + moving.h], t.ys);
  return { dx: x.d, dy: y.d, guidesX: x.at, guidesY: y.at };
}
