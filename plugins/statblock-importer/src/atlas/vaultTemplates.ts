import type { App } from 'obsidian';
import { parseTemplate } from '../atlasModel/statblocks/format/parseTemplate';
import { allBuiltInTemplates } from '../atlasModel/statblocks/library/builtInTemplates';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { freeName, pathIn, safeNoteName } from '../scanJob/noteNames';
import { ensureFolder, type NoteVault } from '../scanJob/noteWriter';
import type { FitTemplate } from '../scanJob/templateFit';
import { ATLAS_FOLDER } from './atlasFolders';

/**
 * The statblock templates a vault has: the ones built into Atlas, which every vault has, and every
 * `.atlastemplate` file, read anywhere in the vault as Atlas reads them. New templates are written
 * where Atlas creates its own.
 */

export const TEMPLATE_FOLDER = `${ATLAS_FOLDER}/statblock-templates`;
export const TEMPLATE_EXTENSION = 'atlastemplate';

export interface TemplateFile {
  readonly path: string;
  /** The file's name without its extension: the template's name. */
  readonly name: string;
  readonly text: string;
}

function builtIns(): FitTemplate[] {
  return allBuiltInTemplates().map((builtIn): FitTemplate => ({
    id: builtIn.id, name: builtIn.name, builtIn: true, template: builtIn.template, raw: { ...builtIn.template }, revision: builtIn.revision,
  }));
}

function fromFile(file: TemplateFile): FitTemplate | null {
  let raw: unknown;
  try {
    raw = JSON.parse(file.text);
  } catch {
    return null;
  }
  const parsed = parseTemplate(raw);
  if (!parsed.template || !isPlainRecord(raw)) return null;
  return { id: parsed.template.id, name: file.name, builtIn: false, template: parsed.template, raw };
}

/**
 * The built-in templates, then the vault's. A file that is no template is passed over, and where
 * two files claim one id the lower path holds it, as in Atlas. Pure.
 */
export function templatesFrom(files: readonly TemplateFile[]): FitTemplate[] {
  const templates = builtIns();
  const ids = new Set(templates.map((template) => template.id));
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const template = fromFile(file);
    if (!template || ids.has(template.id)) continue;
    ids.add(template.id);
    templates.push(template);
  }
  return templates;
}

export async function readVaultTemplates(app: App): Promise<FitTemplate[]> {
  const files: TemplateFile[] = [];
  for (const file of app.vault.getFiles()) {
    if (file.extension.toLowerCase() !== TEMPLATE_EXTENSION) continue;
    try {
      files.push({ path: file.path, name: file.basename, text: await app.vault.cachedRead(file) });
    } catch (error: unknown) {
      console.error(`[Atlas Statblock Importer] The template ${file.path} could not be read`, error);
    }
  }
  return templatesFrom(files);
}

/** A name no template of the vault has: `wanted`, else "wanted 2", "wanted 3", … */
export function freeTemplateName(wanted: string, templates: readonly FitTemplate[], fallback: string): string {
  return freeName(safeNoteName(wanted, fallback), new Set(templates.map((template) => template.name.toLowerCase())));
}

/** Writes a template file named `name` into Atlas's template folder. */
export async function writeTemplateFile(vault: NoteVault, name: string, text: string): Promise<void> {
  await ensureFolder(vault, TEMPLATE_FOLDER);
  await vault.create(pathIn(TEMPLATE_FOLDER, `${name}.${TEMPLATE_EXTENSION}`), text);
}
