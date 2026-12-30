import { parseTemplate } from '../atlasModel/statblocks/format/parseTemplate';
import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { KeptKeys } from '../bookSchema/templateKeys';
import { isKeptId } from './keptSheets';
import type { TokenLabels } from './tokenFields';

/**
 * What a Book read by its own print keeps beside its statblocks: a template for each kind it prints, and the key of
 * every property. A later reading is handed both, so a note already written goes on finding its values and its template.
 */
export interface BookSchema {
  readonly templates: readonly StatblockTemplate[];
  readonly keys: KeptKeys;
}

/** What a Book is read by its own print with; `null` in its place reads it into the vault's templates. */
export interface OwnReading {
  /** The templates are named after the Book. */
  readonly name: string;
  /** What an earlier reading of the Book kept. */
  readonly schema: BookSchema | null;
  readonly labels: TokenLabels;
  /** The Book is a scan throughout: where nothing is found in its recognised text, it keeps the scan reader's reading. */
  readonly pictured: boolean;
}

/** A schema read back from a file as untrusted data; `null` where a template or the keys are not what they should be. */
export function bookSchemaOf(value: unknown): BookSchema | null {
  if (!isPlainRecord(value) || !Array.isArray(value.templates) || !isPlainRecord(value.keys)) return null;
  const templates = value.templates.flatMap((each: unknown) => parseTemplate(each).template ?? []);
  const keys = Object.entries(value.keys).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '');
    return templates.length === value.templates.length ? { templates, keys: Object.fromEntries(keys) } : null;
}

/** What a new reading of the Book is handed of its schema: the templates of its kinds, none a statblock keeps for itself. */
export const ofKinds = ({ templates, keys }: BookSchema): BookSchema => ({ templates: templates.filter(({ id }) => !isKeptId(id)), keys });
