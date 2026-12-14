import type { App } from 'obsidian';
import type { TableLookups } from '../../tools/tableRolls/tableDiceRoll';
import { cachedTemplateId } from '../notes/statblockSource';
import { libraryTemplates } from './readStatblock';

/**
 * The lookup tables of the template of a statblock note, which its table rolls
 * (`table(p, 15) + 4`) read; undefined where the note has no Atlas template or
 * its template has no lookups: a table call then rolls nothing.
 */
export function templateLookups(app: App, notePath: string | undefined): TableLookups | undefined {
  const file = notePath ? app.vault.getFileByPath(notePath) : null;
  const templateId = file ? cachedTemplateId(app, file) : null;
  if (!templateId) return undefined;
  return libraryTemplates(app).get(templateId)?.template.lookups;
}
