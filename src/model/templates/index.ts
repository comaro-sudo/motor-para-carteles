import type { Template } from './common';
import { editorialTemplate } from './editorial';
import { houseTemplate } from './house';
import { lineupTemplate } from './lineup';
import { nightTemplate } from './night';
import { posterTemplate } from './poster';
import { runsheetTemplate } from './runsheet';
import { setTimesTemplate } from './settimes';
import { comunicadoTemplate } from './comunicado';
import { admatTemplate, centerpieceTemplate, collageTemplate, cutoutTemplate, gridTemplate, logoWallTemplate, promoTemplate } from './extra';

/** Every template the generator can use (see docs/templates.md). */
export const TEMPLATES: Template[] = [posterTemplate, houseTemplate, editorialTemplate, lineupTemplate, nightTemplate, admatTemplate, gridTemplate, collageTemplate, promoTemplate, centerpieceTemplate, cutoutTemplate, logoWallTemplate];

/** Made on request only (never in flyer batches): set-times for fans, running order for bands, the band's comunicados. */
export const SPECIAL_TEMPLATES: Template[] = [setTimesTemplate, runsheetTemplate, comunicadoTemplate];

/** Every template, flyers first: for lookups, the gallery's layout filter and labels. */
export const ALL_TEMPLATES: Template[] = [...TEMPLATES, ...SPECIAL_TEMPLATES];

export const getTemplate = (id: string): Template | undefined => ALL_TEMPLATES.find((t) => t.id === id);

export type { BuildCtx, Template, TemplateResult } from './common';
