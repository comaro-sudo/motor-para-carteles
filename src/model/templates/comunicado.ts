/**
 * Comunicado: the band's written statement as an image (docs/plans/flyers/comunicado-plan.md). Not a flyer: no
 * date, venue or tickets (user, 2026-12-24). The band's words are used as written (`parseComunicado`):
 *
 *        [BRAILLE logo]
 *         COMUNICADO
 *   Hola, público de BRAILLE:
 *   Queremos dar a conocer que la fecha …
 *   …
 *                        — BRAILLE
 *
 * Three backdrops (`style.backdrop`, as the set-times image): `plain` (a letter on the show's colour), `photo` (the
 * band photo darkened, the text below the faces) and `split` (the photo on the top part, the text below). The
 * body is set in the reading font at the largest size that fits; a text too long for one image at a size that
 * reads on a phone goes to 2–3 carousel slides (`style.slide`), logo and title on the first, sign-off on the last.
 */
import { fitComunicado, parseComunicado, type Fit } from '../comunicado';
import { facesOfPhoto } from '../faceLayout';
import type { FontRef } from '../fontPairs';
import type { FlyerElement, ImageElement } from '../types';
import { bandLogo, logoHeadline, photoBox, writer, type BuildCtx, type Template } from './common';

/** Body size limits, in artboard widths: the minimum reads on a phone (~30 px at 1080), the maximum stays a letter. */
export const COM_MIN = 0.028;
export const COM_MAX = 0.05;
export const COM_LINE_HEIGHT = 1.35;
/** Space between paragraphs, in lines. */
export const COM_PARAGRAPH_GAP = 0.55;
export const COM_MAX_SLIDES = 3;
/** Photo backdrop: darkened like the set-times image, so white text reads anywhere on it. */
export const COM_DARKEN = -0.5;
/** Split backdrop: the photo's share of the height. */
export const COM_SPLIT = 0.3;
/** Photo backdrop: the text starts no higher than this share of the height. */
export const COM_PHOTO_TOP = 0.4;

const TITLE_TRACK = 0.06;

/** Body, sign-off and title fonts: the reading face (the pair's light note face, else its meta face). */
function fontsOf(ctx: BuildCtx): { body: FontRef; sign: FontRef; title: FontRef } {
  const { fonts } = ctx;
  return { body: fonts.note ?? fonts.meta, sign: { family: fonts.meta.family, weight: Math.max(fonts.meta.weight, 700) }, title: fonts.display };
}

export const comunicadoTemplate: Template = {
  id: 'comunicado',
  name: 'Comunicado',
  description: "The band's statement, word for word, in the show's look: logo, title, paragraphs, sign-off.",
  fontKinds: ['condensed', 'heavy', 'serif', 'mono'],
  placements: ['full'],
  photoAspect: 1.33,
  preference: 0,
  inFirstBatch: false,
  applies: (show) => parseComunicado(show.comunicado ?? '').paragraphs.length > 0,
  treatments: { color: 1 },

  build(ctx) {
    const w = writer(ctx);
    const { f, copy } = w;
    const { style } = ctx;
    const backdrop = style.backdrop === 'photo' || style.backdrop === 'split' ? style.backdrop : 'plain';
    const text = parseComunicado(ctx.show.comunicado ?? '');
    const { body, sign, title: titleFont } = fontsOf(ctx);
    const m = (t: string, fr: FontRef) => ctx.measure(t, fr.family, fr.weight, false);
    const els: FlyerElement[] = [];
    let top = f.sy;
    const bottom = f.sy + f.sh;
    const { fg, accent } = style;
    let background = style.bg;
    let shadow = false;

    // --- Backdrop ---------------------------------------------------------------------------
    if (backdrop === 'photo' && ctx.photo) {
      const p = photoBox(ctx, { x: 0, y: 0, w: f.W, h: f.H }, 'mainPhoto', { faceY: 0.18 });
      if (p) {
        const darker: ImageElement = { ...p, luminance: (p.luminance ?? 0) + COM_DARKEN };
        els.push(darker);
        // The text never covers a face (it starts below the lowest one) and leaves the photo's top part showing,
        // so the band is there even when no face was found.
        const faces = facesOfPhoto(darker, ctx.assets[darker.assetId], f.W, f.H);
        top = Math.max(top, f.H * COM_PHOTO_TOP, ...faces.map((r) => r.y + r.h + f.gap * 2));
      }
      background = '#000000';
      shadow = true;
    } else if (backdrop === 'split' && ctx.photo) {
      const h = f.H * COM_SPLIT;
      const p = photoBox(ctx, { x: 0, y: 0, w: f.W, h });
      if (p) {
        els.push(p);
        top = Math.max(top, h + f.gap * 2);
      }
    }

    // --- Header (first slide): logo, or the band's name, then the title -------------------------
    const logo = bandLogo(ctx);
    const titleText = (text.title ?? copy.comunicado).toUpperCase();
    const titlePx = Math.min(f.W * 0.075, (f.sw * 0.9) / Math.max(1e-6, m(titleText, titleFont) + TITLE_TRACK * titleText.length));
    // With a photo the band is already there (and the sign-off names it): the logo only heads the plain letter,
    // which leaves the text its room.
    const logoH = logo && backdrop === 'plain' ? f.sh * 0.1 : 0;
    const headH = (logoH ? logoH + f.gap * 2 : 0) + titlePx * 1.1 + f.gap * 3;
    const signPx = f.W * 0.036;
    const signH = text.signOff ? signPx * 1.2 + f.gap * 2 : 0;
    const slideMark = f.W * 0.022;

    // --- Fit the paragraphs -------------------------------------------------------------------
    const avail = bottom - top - slideMark * 1.6;
    const fit: Fit = fitComunicado(text.paragraphs, {
      boxW: f.sw,
      boxH: avail,
      firstReserve: headH,
      lastReserve: signH,
      measure: (t) => m(t, body),
      lineHeight: COM_LINE_HEIGHT,
      paragraphGap: COM_PARAGRAPH_GAP,
      minPx: f.W * COM_MIN,
      maxPx: f.W * COM_MAX,
      maxSlides: COM_MAX_SLIDES,
    });
    const slides = fit.slides.length;
    const k = Math.min(Math.max(0, style.slide ?? 0), slides - 1);
    const first = k === 0;
    const last = k === slides - 1;
    const px = fit.px;
    const paras = fit.slides[k];
    const lineH = px * COM_LINE_HEIGHT;
    const paraH = (i: number) => w.lines(text.paragraphs[i], body, px) * lineH;
    const bodyH = paras.reduce((h, i, j) => h + paraH(i) + (j ? lineH * COM_PARAGRAPH_GAP : 0), 0);
    const blockH = (first ? headH : 0) + bodyH + (last ? signH : 0);

    // The block: at the bottom over the photo, centred in its room on the letter and under a split photo.
    const room = bottom - slideMark * 1.6 - top;
    let y = backdrop === 'photo' ? top + Math.max(0, room - blockH) : top + Math.max(0, (room - blockH) / 2);

    if (first) {
      if (logoH && logo) {
        const { el, h } = logoHeadline(ctx, logo, y, f.sw * 0.5, logoH, fg, 'center');
        els.push({ ...el, y: (y + (logoH - h) / 2) / f.H });
        y += logoH + f.gap * 2;
      }
      els.push(w.text('comTitle', 'meta', 'Comunicado title', titleText, titleFont, titlePx, y, { align: 'center', letterSpacing: TITLE_TRACK, fill: accent, shadow }));
      y += titlePx * 1.1 + f.gap * 3;
    }
    paras.forEach((i, j) => {
      if (j) y += lineH * COM_PARAGRAPH_GAP;
      els.push(w.text(`comPara:${i}`, 'free', `Paragraph ${i + 1}`, text.paragraphs[i], body, px, y, { align: 'left', lineHeight: COM_LINE_HEIGHT, fill: fg, shadow }));
      y += paraH(i);
    });
    if (last && text.signOff) {
      y += f.gap * 2;
      els.push(w.text('comSign', 'meta', 'Sign-off', text.signOff, sign, signPx, y, { align: 'right', fill: accent, shadow }));
    }
    if (slides > 1) {
      els.push(w.text('comSlide', 'meta', 'Slide number', `${k + 1}/${slides}`, body, slideMark, bottom - slideMark, { align: 'right', fill: fg, opacity: 0.7, shadow }));
    }
    return { background, elements: els };
  },
};

/** How many slides the show's comunicado needs on this artboard (the generator makes one recipe per slide). */
export function comunicadoSlides(ctx: BuildCtx): number {
  const res = comunicadoTemplate.build({ ...ctx, style: { ...ctx.style, slide: 99 } });
  const mark = res.elements.find((e) => e.bind === 'comSlide');
  return mark && mark.type === 'text' ? +mark.text.split('/')[1] : 1;
}
