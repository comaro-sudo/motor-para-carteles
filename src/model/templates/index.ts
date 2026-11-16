import type { Template } from './common';
import { editorialTemplate } from './editorial';
import { houseTemplate } from './house';
import { posterTemplate } from './poster';

/** Every template the generator can use (see docs/templates.md). */
export const TEMPLATES: Template[] = [posterTemplate, houseTemplate, editorialTemplate];

export const getTemplate = (id: string): Template | undefined => TEMPLATES.find((t) => t.id === id);

export type { BuildCtx, Template, TemplateResult } from './common';
