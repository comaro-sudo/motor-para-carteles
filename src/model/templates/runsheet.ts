/**
 * Running-order image for the bands ("ITINERARIO"; docs/band-schedule-plan.md).
 *
 * One plain, readable 3:4 (1080×1440) table for the musicians and crew (WhatsApp group / backstage):
 * - Always Spanish (user decision 2026-12-12): ITINERARIO · event, date · venue · span,
 *   columns HORARIO / BANDA / BLOQUE / DURACIÓN.
 * - White background, black bold capitals for act rows, regular grey for crew rows (stage changes,
 *   closing, soundcheck…), light zebra stripes so rows are easy to follow on a phone.
 * - No photo, no logo, no flyer colours; the main band is equal to every other band.
 */
import { formatDuration, formatTimeRange, runningOrderHeader, runningOrderRows } from '../setTimes';
import type { FlyerElement } from '../types';
import { writer, type Template } from './common';

const BG = '#ffffff';
const INK = '#111111';
const MUTED = '#5c6066';
const CREW_INK = '#666b73';
const HEADER_BAR = '#e6e8ec';
const ZEBRA = '#f4f5f7';

export const runsheetTemplate: Template = {
  id: 'runsheet',
  name: 'Itinerario (bandas)',
  description: 'Tabla limpia con todos los bloques (bandas, cambios de escenario y cierre) para enviar a las bandas.',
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
    const rows = runningOrderRows(ctx.show);
    const { title, info } = runningOrderHeader(ctx.show, rows);
    // Clean sans-serif for maximum phone readability.
    const family = ctx.fonts.meta.family;
    const bold = { family, weight: 700 };
    const regular = { family, weight: 400 };
    const els: FlyerElement[] = [];

    let y = f.sy + f.gap * 0.4;

    // --- Header: ITINERARIO · EVENT + date · venue · span ------------------------------------
    const titlePx = w.fit(title, bold, 0.04, f.sw * 0.96, f.sw * 0.048, f.sw * 0.026);
    els.push(
      w.text('runTitle', 'headliner', 'Título itinerario', title, bold, titlePx, y, {
        align: 'left',
        letterSpacing: 0.04,
        fill: INK,
        strokeWidth: 0,
      }),
    );
    y += titlePx * 1.25;

    if (info) {
      const infoPx = w.fit(info, regular, 0.03, f.sw * 0.98, f.sw * 0.025, f.sw * 0.016);
      const infoLines = w.lines(info, regular, infoPx, 0.03, f.sw);
      els.push(
        w.text('runInfo', 'meta', 'Fecha y lugar', info, regular, infoPx, y, {
          align: 'left',
          letterSpacing: 0.03,
          lineHeight: 1.25,
          fill: MUTED,
          strokeWidth: 0,
        }),
      );
      y += infoPx * 1.25 * infoLines + f.gap * 1.4;
    } else {
      y += f.gap * 1.2;
    }

    if (!rows.length) return { background: BG, elements: els };

    // --- Table geometry ----------------------------------------------------------------------
    const availH = f.sy + f.sh - y;
    const headH = Math.min(f.sw * 0.052, availH * 0.08);
    const headPx = Math.max(f.sw * 0.017, headH * 0.44);
    const tableAvail = Math.max(100, availH - headH - f.gap * 0.35);
    const rowH = Math.min(f.sw * 0.084, tableAvail / rows.length);
    const basePx = Math.max(f.sw * 0.017, Math.min(f.sw * 0.03, rowH * 0.43));

    const padX = f.sw * 0.018;
    const innerW = f.sw - padX * 2;
    const timeColW = innerW * 0.34;
    const durColW = innerW * 0.14;
    const colGap = innerW * 0.025;
    const actColW = innerW - timeColW - durColW - colGap * 2;

    const timeX = f.sx + padX;
    const actX = timeX + timeColW + colGap;
    const durX = actX + actColW + colGap;

    // Fit row font size so the longest time range, act name, and duration all stay on one line.
    const m = (t: string, fr: { family: string; weight: number }) => ctx.measure(t, fr.family, fr.weight, false);
    let px = basePx;
    const timeStrings = rows.map((r) => formatTimeRange(r.start, r.end));
    const actStrings = rows.map((r) => (r.crew ? r.name : r.name.toUpperCase()));
    const durStrings = rows.map((r) => formatDuration(r.durationMin));
    while (px > f.sw * 0.015) {
      const maxTime = Math.max(...timeStrings.map((t) => m(t, regular) * px * 0.94));
      const maxAct = Math.max(...rows.map((r, i) => m(actStrings[i], r.crew ? regular : bold) * px));
      const maxDur = Math.max(...durStrings.map((t) => m(t, regular) * px * 0.92));
      if (maxTime <= timeColW * 0.98 && maxAct <= actColW * 0.98 && maxDur <= durColW * 0.98) break;
      px *= 0.95;
    }
    const timePx = px * 0.94;
    const durPx = px * 0.92;

    // --- Column headers ----------------------------------------------------------------------
    const headTextY = y + (headH - headPx) / 2;
    const headPadRatio = Math.max(0.25, (headH - headPx) / (2 * headPx));
    els.push(
      w.text('runHeadTime', 'meta', 'Columna horario', 'HORARIO', bold, headPx, headTextY, {
        align: 'left',
        letterSpacing: 0.06,
        x: timeX / f.W,
        w: innerW / f.W,
        fill: MUTED,
        strokeWidth: 0,
        label: { shape: 'box', fill: HEADER_BAR, padding: headPadRatio, fullWidth: true },
      }),
      w.text('runHeadAct', 'meta', 'Columna banda', 'BANDA / BLOQUE', bold, headPx, headTextY, {
        align: 'left',
        letterSpacing: 0.06,
        x: actX / f.W,
        w: actColW / f.W,
        fill: MUTED,
        strokeWidth: 0,
      }),
      w.text('runHeadLen', 'meta', 'Columna duración', 'DURACIÓN', bold, headPx, headTextY, {
        align: 'right',
        letterSpacing: 0.06,
        x: durX / f.W,
        w: durColW / f.W,
        fill: MUTED,
        strokeWidth: 0,
      }),
    );
    y += headH + f.gap * 0.2;

    // --- Table rows --------------------------------------------------------------------------
    const stripePadRatio = Math.max(0.2, (rowH - timePx) / (2 * timePx));
    rows.forEach((r, k) => {
      const cy = y + rowH / 2;
      const isZebra = k % 2 === 1;
      const timeText = timeStrings[k];
      const actText = actStrings[k];
      const durText = durStrings[k];
      const actFont = r.crew ? regular : bold;
      const actColor = r.crew ? CREW_INK : INK;
      const sideColor = r.crew ? CREW_INK : INK;

      els.push(
        w.text(`runTime:${k}`, 'meta', `Fila ${k + 1} horario`, timeText, regular, timePx, cy - timePx * 0.5, {
          align: 'left',
          x: timeX / f.W,
          w: (isZebra ? innerW : timeColW) / f.W,
          fill: sideColor,
          strokeWidth: 0,
          ...(isZebra ? { label: { shape: 'box', fill: ZEBRA, padding: stripePadRatio, fullWidth: true } } : {}),
        }),
        w.text(`runAct:${k}`, r.crew ? 'meta' : 'support', `Fila ${k + 1} bloque`, actText, actFont, px, cy - px * 0.5, {
          align: 'left',
          x: actX / f.W,
          w: actColW / f.W,
          fill: actColor,
          strokeWidth: 0,
        }),
      );
      if (durText) {
        els.push(
          w.text(`runLen:${k}`, 'meta', `Fila ${k + 1} duración`, durText, regular, durPx, cy - durPx * 0.5, {
            align: 'right',
            x: durX / f.W,
            w: durColW / f.W,
            fill: sideColor,
            strokeWidth: 0,
          }),
        );
      }
      y += rowH;
    });

    return { background: BG, elements: els };
  },
};
