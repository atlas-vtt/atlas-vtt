import { MAX_NAME_LENGTH } from '../noteNames';
import { baseProperties, TEMPLATE_KEY, type NoteProperties } from '../noteText';
import { statblockName } from '../scanJobTypes';
import { fileKey, type BookDraft, type DraftStatblock, type DraftToken, type Imported } from './bookDraft';
import { cropKey } from './cropKey';
import { wornToken, withImported } from './importList';
import { sameProperties } from './noteMerge';

/**
 * What imports took of a draft written before that was kept (`Imported`), or since by a version that does not keep it,
 * told from the records of what they made: a statblock whose note was last written with the values and the picture it has
 * now, and a token made of the square and by the name it has now. What was changed since waits for the next import. Pure.
 */

const withoutTemplate = (properties: NoteProperties): NoteProperties => Object.fromEntries(Object.entries(properties).filter(([key]) => key !== TEMPLATE_KEY));

export function importedBefore(draft: BookDraft): Imported {
  const saved = new Map(draft.saved.map((file) => [fileKey(file.of), file]));
  const library = new Map(draft.library.map((token) => [fileKey(token.of), token]));
  /** What the picture of an item was made of, as its record says it. */
  const pictureOf = (kind: 'art' | 'token', id: string): string | undefined => library.get(fileKey({ kind, id }))?.made.art ?? saved.get(fileKey({ kind, id }))?.made;
  const wasStatblock = (statblock: DraftStatblock): boolean => {
    const note = saved.get(fileKey({ kind: 'note', id: statblock.id }));
    if (!note) return false;
    const { art } = statblock;
    const worn = wornToken(draft, statblock);
    const pictured = art?.kind === 'vault' ? note.image === art.path || pictureOf('art', statblock.id) === `vault|${art.path}`
      : art ? pictureOf('art', statblock.id) === cropKey(art.crop)
        : worn ? pictureOf('token', worn.id) === cropKey(worn.crop) : true;
    // One without a name was given one.
    const given = note.base?.name;
    const name = statblockName(statblock) ?? (typeof given === 'string' ? given : '');
    return pictured && (note.base === undefined || sameProperties(withoutTemplate(note.base), withoutTemplate(baseProperties(statblock.fields, name, ''))));
  };
  const wasToken = (token: DraftToken): boolean => {
    if (pictureOf('token', token.id) !== cropKey(token.crop)) return false;
    const [called, name] = [library.get(fileKey({ kind: 'token', id: token.id }))?.made.name, token.name.trim()];
    // One without a name was given one, and one drawn for a statblock goes by that statblock's.
    return called === undefined || name === '' || token.statblock !== undefined || called === name.slice(0, MAX_NAME_LENGTH).trim();
  };
  const finished = { statblocks: draft.statblocks.filter(wasStatblock).map(({ id }) => id), tokens: draft.tokens.filter(wasToken).map(({ id }) => id) };
  const { imported } = withImported({ ...draft, imported: {} }, draft, finished, 0);
  return Object.fromEntries(Object.entries(imported).map(([key, item]) => [key, { ...item, at: null }]));
}
