import type { Template } from './common';
import { editorialTemplate } from './editorial';
import { houseTemplate } from './house';
import { lineupTemplate } from './lineup';
import { nightTemplate } from './night';
import { posterTemplate } from './poster';
import { admatTemplate, centerpieceTemplate, collageTemplate, cutoutTemplate, gridTemplate, logoWallTemplate, promoTemplate } from './extra';

/** Every template the generator can use (see docs/templates.md). */
export const TEMPLATES: Template[] = [posterTemplate, houseTemplate, editorialTemplate, lineupTemplate, nightTemplate, admatTemplate, gridTemplate, collageTemplate, promoTemplate, centerpieceTemplate, cutoutTemplate, logoWallTemplate];

export const getTemplate = (id: string): Template | undefined => TEMPLATES.find((t) => t.id === id);

export type { BuildCtx, Template, TemplateResult } from './common';
