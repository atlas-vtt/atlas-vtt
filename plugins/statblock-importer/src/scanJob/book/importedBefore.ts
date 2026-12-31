import { MAX_NAME_LENGTH } from '../noteNames';
import { baseProperties } from '../noteText';
import { statblockName } from '../scanJobTypes';
import { fileKey, type BookDraft, type DraftStatblock, type DraftToken, type Imported } from './bookDraft';
import { cropKey } from './cropKey';
import { namedPicture, withImported, wornToken } from './importList';
import { sameProperties } from './noteMerge';

/**
 * What imports took of a draft written before that was kept (`Imported`), or since by a version that does not keep it,
 * told from the records of what they made: a statblock whose note was last written with the values, the template and the
 * picture it has now, and a token made of the square and by the name it has now. What was changed since, or cannot be told,
 * waits for the next import, which leaves what is there as it is. Pure.
 */

export function importedBefore(draft: BookDraft): Imported {
  const saved = new Map(draft.saved.map((file) => [fileKey(file.of), file]));
  const library = new Map(draft.library.map((token) => [fileKey(token.of), token]));
  const byId = new Map(draft.statblocks.map((statblock) => [statblock.id, statblock]));
  /** What the picture of an item was made of, as its record says it. */
  const pictureOf = (kind: 'art' | 'token', id: string): string | undefined => library.get(fileKey({ kind, id }))?.made.art ?? saved.get(fileKey({ kind, id }))?.made;
  const templateOf = ({ templateId }: DraftStatblock): string | null => saved.get(fileKey(templateId === null ? { kind: 'template' } : { kind: 'template', for: templateId }))?.templateId ?? templateId ?? draft.templateId;
  const wasStatblock = (statblock: DraftStatblock): boolean => {
    const note = saved.get(fileKey({ kind: 'note', id: statblock.id }));
    if (!note?.base || (note.image ?? null) !== namedPicture(draft, statblock)) return false;
    const { art } = statblock;
    const worn = wornToken(draft, statblock);
    const drawn = art?.kind === 'crop' ? pictureOf('art', statblock.id) === cropKey(art.crop) : !worn || pictureOf('token', worn.id) === cropKey(worn.crop);
    // One without a name was given one.
    const given = note.base.name;
    return drawn && sameProperties(note.base, baseProperties(statblock.fields, statblockName(statblock) ?? (typeof given === 'string' ? given : ''), templateOf(statblock) ?? ''));
  };
  const wasToken = (token: DraftToken): boolean => {
    if (pictureOf('token', token.id) !== cropKey(token.crop)) return false;
    const called = library.get(fileKey({ kind: 'token', id: token.id }))?.made.name;
    const drawnFor = token.statblock === undefined ? undefined : byId.get(token.statblock);
    const name = ((drawnFor && statblockName(drawnFor)) || token.name).trim();
    // A picture file bears its token's name only as it was first written, and one without a name was given one: neither says it is unchanged.
    return called !== undefined && called === name.slice(0, MAX_NAME_LENGTH).trim();
  };
  const finished = { statblocks: draft.statblocks.filter(wasStatblock).map(({ id }) => id), tokens: draft.tokens.filter(wasToken).map(({ id }) => id) };
  const { imported } = withImported({ ...draft, imported: {} }, { ...draft, imported: {} }, finished, 0);
  return Object.fromEntries(Object.entries(imported).map(([key, item]) => [key, { ...item, at: null }]));
}
