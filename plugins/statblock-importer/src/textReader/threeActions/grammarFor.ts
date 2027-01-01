import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import type { TemplateInput } from '../readLayout';
import { grammarStatblock } from './grammarStatblock';
import { CREATURE_TEMPLATE, HAZARD_TEMPLATE } from './readThreeActions';

const idOf = ({ json }: TemplateInput): unknown => (isPlainRecord(json) ? json.id : null);

/** The templates a statblock of the three-action grammar is read into are among those the Book is read for. */
export function offersGrammar(templates: readonly TemplateInput[]): boolean {
  const ids = new Set(templates.map(idOf));
  return ids.has(CREATURE_TEMPLATE) && ids.has(HAZARD_TEMPLATE);
}

/** Reads a frame by its grammar; one that reads nothing where the Book is read for templates of another game. */
export function grammarFor(templates: readonly TemplateInput[]): typeof grammarStatblock {
  return offersGrammar(templates) ? grammarStatblock : () => null;
}
