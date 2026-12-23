/**
 * Running-order image for the bands ("ITINERARIO"; docs/plans/flyers/band-schedule-plan.md).
 *
 * Styled like the fans' plain set-times cards (02 solid black / 08 solid bold colour) instead of a
 * corporate table (user decision 2026-12-12):
 * - Always 3:4 (1080×1440), always Spanish, no photo, no logo, no zebra stripes or table chrome.
 * - Centered header: ITINERARIO, event subtitle, date · span.
 * - Centered 2-column list: right-aligned time range + left-aligned band name (big condensed caps,
 *   all bands equal) with small duration; crew rows (Cambio de escenario, cierre) smaller and muted.
 * - Centered footer with extra band-member info: venue, address, doors time, and optional band notes.
 * - Long schedules (festivals) go to two columns when one column would make the rows much smaller
 *   (`setRunsheetColumns`; band-schedule-plan.md "Format").
 */
import { contrast, luminance, shade } from '../color';
import { formatDuration, formatTimeRange, runningOrderFooter, runningOrderHeader, runningOrderRows } from '../setTimes';
import type { FlyerElement } from '../types';
import { writer, type Template } from './common';

const ACT_UNIT = 1.0;
const CREW_UNIT = 0.66;
const ROW_PITCH = 1.38;
/** Two columns only when they make the rows at least this much bigger than one column. */
const TWO_COL_GAIN = 1.15;

/** Two columns for long schedules: on since the user OK'd the preview (2026-12-23). */
let columnsOn = true;
export function setRunsheetColumns(on: boolean): void {
  columnsOn = on;
}

export const runsheetTemplate: Template = {
  id: 'runsheet',
  name: 'Itinerario (bandas)',
  description: 'Horarios completos para las bandas (incluyendo cambios de escenario, cierre, dirección y notas) en estilo cartel limpio.',
  fontKinds: ['condensed', 'heavy', 'serif', 'mono'],
  placements: ['full'],
  photoAspect: 1.33,
  preference: 0,
  inFirstBatch: false,
  applies: (show) => runningOrderRows(show).length >= 1,
  treatments: { color: 1 },

  build(ctx) {
    const w = writer(ctx);
    const { f } = w;
    const { style, fonts } = ctx;
    const rows = runningOrderRows(ctx.show);
    const { title, subtitle, info } = runningOrderHeader(ctx.show, rows);
    const { venueLine, metaLine, notesLine } = runningOrderFooter(ctx.show);

    const bg = style.bg || '#000000';
    const fg = style.fg || '#ffffff';
    const isDarkBg = luminance(bg) < 0.35;
    // Muted tonal colour for crew rows, durations, and secondary metadata (still readable).
    const crewCandidate = isDarkBg ? '#8e9299' : shade(bg, 0.22, 0.45);
    const muted = contrast(crewCandidate, bg) >= 3.2 ? crewCandidate : style.accent || fg;
    const timeActColor = style.accent && contrast(style.accent, bg) >= 4.0 ? style.accent : fg;

    const display = fonts.display;
    const metaBold = { family: fonts.meta.family, weight: 700 };
    const metaReg = { family: fonts.meta.family, weight: 400 };
    const m = (t: string, fr: { family: string; weight: number }, track = 0) =>
      ctx.measure(t, fr.family, fr.weight, false) + track * t.length;

    const els: FlyerElement[] = [];

    // --- Header & Footer heights (budgeted so the centered block fits cleanly in the safe area) --
    const titlePx = Math.min(f.sw * 0.115, (f.sw * 0.72) / Math.max(1e-6, m(title, display, 0.08)));
    const subPx = subtitle ? w.fit(subtitle, display, 0.06, f.sw * 0.82, f.sw * 0.044, f.sw * 0.026) : 0;
    const infoPx = info ? w.fit(info, metaBold, 0.06, f.sw * 0.92, f.sw * 0.023, f.sw * 0.015) : 0;
    const headerH =
      titlePx * 1.05 +
      (subtitle ? subPx * 1.15 + f.gap * 0.25 : 0) +
      (info ? infoPx * 1.25 + f.gap * 0.3 : 0);

    const footerLines = [venueLine, metaLine].filter(Boolean).join('\n');
    const footerPx = footerLines ? w.fit(footerLines, metaBold, 0.05, f.sw * 0.94, f.sw * 0.022, f.sw * 0.015) : 0;
    const footerLineCount = footerLines ? w.lines(footerLines, metaBold, footerPx, 0.05, f.sw * 0.94) : 0;
    const notesPx = notesLine ? w.fit(notesLine, metaReg, 0.03, f.sw * 0.92, f.sw * 0.022, f.sw * 0.015) : 0;
    const notesLineCount = notesLine ? w.lines(notesLine, metaReg, notesPx, 0.03, f.sw * 0.92) : 0;
    const footerH =
      (footerLines ? footerPx * 1.35 * footerLineCount : 0) +
      (notesLine ? notesPx * 1.3 * notesLineCount + (footerLines ? f.gap * 0.5 : 0) : 0);

    const topGap = f.gap * 1.8;
    const bottomGap = footerH > 0 ? f.gap * 1.8 : 0;
    const availListH = Math.max(120, f.sh - headerH - footerH - topGap - bottomGap);

    // --- List sizing (same centered 2-column rhythm as 02 / 08) ---------------------------------
    const items = rows.map((r) => ({
      ...r,
      time: formatTimeRange(r.start, r.end),
      dur: formatDuration(r.durationMin),
      label: r.crew
        ? `${r.name}${r.durationMin ? ` · ${formatDuration(r.durationMin)}` : ''}`
        : r.name.toUpperCase(),
    }));
    type Item = (typeof items)[number];
    const unitsOf = (list: Item[]) => list.reduce((s, r) => s + (r.crew ? CREW_UNIT : ACT_UNIT), 0);
    const TIME_ACT_SCALE = 0.58;
    const TIME_CREW_SCALE = 0.5;
    const CREW_TEXT_SCALE = 0.52;
    const DUR_SCALE = 0.44;
    const ACT_TRACK = 0.03;

    const timeColW = (list: Item[], px: number) =>
      Math.max(
        ...list.map((r) => m(r.time, r.crew ? metaReg : metaBold) * px * (r.crew ? TIME_CREW_SCALE : TIME_ACT_SCALE)),
      );
    const rightColW = (list: Item[], px: number) =>
      Math.max(
        ...list.map((r) =>
          r.crew
            ? m(r.label, metaReg) * px * CREW_TEXT_SCALE
            : m(r.label, display, ACT_TRACK) * px + (r.dur ? px * 0.28 + m(r.dur, metaReg) * px * DUR_SCALE : 0),
        ),
      );
    const colGap = (px: number) => px * 0.5;
    const blockW = (list: Item[], px: number) => timeColW(list, px) + colGap(px) + rightColW(list, px);
    /** Row size (act name px) for a list in a column `maxW` wide. */
    const sizeFor = (list: Item[], maxW: number) => {
      let p = Math.min(f.sw * 0.068, availListH / Math.max(1, unitsOf(list) * ROW_PITCH));
      while (p > f.sw * 0.024 && blockW(list, p) > maxW) p *= 0.96;
      return p;
    };

    // One centred column, or two (split where the heights match best).
    let columns: Item[][] = [items];
    let px = sizeFor(items, f.sw * 0.96);
    if (columnsOn && items.length >= 8) {
      const total = unitsOf(items);
      // The right column starts with a band, not a stage change.
      let best = -1;
      const off = (k: number) => Math.abs(unitsOf(items.slice(0, k)) - total / 2);
      for (let k = 1; k < items.length; k++) if (!items[k].crew && (best < 0 || off(k) < off(best))) best = k;
      if (best < 0) best = Math.ceil(items.length / 2);
      const two = [items.slice(0, best), items.slice(best)];
      const px2 = Math.min(...two.map((c) => sizeFor(c, f.sw * 0.46)));
      if (px2 > px * TWO_COL_GAIN) [columns, px] = [two, px2];
    }

    const listH = Math.max(...columns.map((c) => unitsOf(c) * px * ROW_PITCH));
    const totalH = headerH + topGap + listH + bottomGap + footerH;
    let y = f.sy + Math.max(0, (f.sh - totalH) / 2);

    // --- Draw Header ----------------------------------------------------------------------------
    els.push(
      w.text('runTitle', 'headliner', 'Título itinerario', title, display, titlePx, y, {
        align: 'center',
        letterSpacing: 0.08,
        fill: timeActColor,
        strokeWidth: 0,
      }),
    );
    y += titlePx * 1.05;

    if (subtitle) {
      y += f.gap * 0.2;
      els.push(
        w.text('runSub', 'meta', 'Evento', subtitle, display, subPx, y, {
          align: 'center',
          letterSpacing: 0.06,
          fill: fg,
          strokeWidth: 0,
        }),
      );
      y += subPx * 1.15;
    }

    if (info) {
      y += f.gap * 0.3;
      els.push(
        w.text('runInfo', 'meta', 'Fecha y horario', info, metaBold, infoPx, y, {
          align: 'center',
          letterSpacing: 0.06,
          fill: muted,
          strokeWidth: 0,
        }),
      );
      y += infoPx * 1.25;
    }

    y += topGap;

    // --- Draw Rows (each column a centered time + name block) ----------------------------------
    const listTop = y;
    let k = -1;
    columns.forEach((col, ci) => {
      y = listTop;
      const centre = columns.length === 1 ? f.sx + f.sw / 2 : f.sx + f.sw * (ci === 0 ? 0.25 : 0.75);
      const tw = timeColW(col, px);
      const gap = colGap(px);
      const x0 = centre - blockW(col, px) / 2;
      const nameX = x0 + tw + gap;

      col.forEach((r) => {
        k++;
        const rowH = (r.crew ? CREW_UNIT : ACT_UNIT) * px * ROW_PITCH;
        const cy = y + rowH / 2;
        const tpx = px * (r.crew ? TIME_CREW_SCALE : TIME_ACT_SCALE);
        const tFont = r.crew ? metaReg : metaBold;

        // Left column: right-aligned time range
        els.push(
          w.text(`runTime:${k}`, 'meta', `Fila ${k + 1} horario`, r.time, tFont, tpx, cy - tpx * 0.5, {
            align: 'right',
            x: (x0 - tw * 0.04) / f.W,
            w: (tw * 1.04) / f.W,
            fill: r.crew ? muted : timeActColor,
            strokeWidth: 0,
          }),
        );

        if (r.crew) {
          const cpx = px * CREW_TEXT_SCALE;
          const cw = m(r.label, metaReg) * cpx;
          els.push(
            w.text(`runAct:${k}`, 'meta', `Fila ${k + 1} bloque`, r.label, metaReg, cpx, cy - cpx * 0.5, {
              align: 'left',
              x: nameX / f.W,
              w: (cw * 1.08 + 4) / f.W,
              fill: muted,
              strokeWidth: 0,
            }),
          );
        } else {
          const aw = m(r.label, display, ACT_TRACK) * px;
          const ay = cy - px * 0.5;
          els.push(
            w.text(`runAct:${k}`, 'support', `Fila ${k + 1} banda`, r.label, display, px, ay, {
              align: 'left',
              letterSpacing: ACT_TRACK,
              x: nameX / f.W,
              w: (aw * 1.06 + 4) / f.W,
              fill: fg,
              strokeWidth: 0,
            }),
          );
          if (r.dur) {
            const dpx = px * DUR_SCALE;
            const dw = m(r.dur, metaReg) * dpx;
            const dx = nameX + aw + px * 0.28;
            els.push(
              w.text(`runLen:${k}`, 'meta', `Fila ${k + 1} duración`, r.dur, metaReg, dpx, ay + (px - dpx) * 0.72, {
                align: 'left',
                x: dx / f.W,
                w: (dw * 1.12 + 4) / f.W,
                fill: muted,
                strokeWidth: 0,
              }),
            );
          }
        }
        y += rowH;
      });
    });
    y = listTop + listH;

    // --- Draw Footer (venue, address, doors, band notes) ----------------------------------------
    if (footerH > 0) {
      y += bottomGap;
      if (footerLines) {
        els.push(
          w.text('runFooter', 'meta', 'Lugar y puertas', footerLines, metaBold, footerPx, y, {
            align: 'center',
            letterSpacing: 0.05,
            lineHeight: 1.35,
            fill: fg,
            strokeWidth: 0,
          }),
        );
        y += footerPx * 1.35 * footerLineCount;
      }
      if (notesLine) {
        if (footerLines) y += f.gap * 0.5;
        els.push(
          w.text('runNotes', 'meta', 'Notas para bandas', notesLine, metaReg, notesPx, y, {
            align: 'center',
            letterSpacing: 0.03,
            lineHeight: 1.3,
            fill: muted,
            strokeWidth: 0,
          }),
        );
      }
    }

    return { background: bg, elements: els };
  },
};
