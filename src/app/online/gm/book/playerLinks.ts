import { noteLinkTargets } from '../../../services/noteLinkTargets';
import { fieldPatches } from '../../../statblocks/editor/statblock-pane/valuePatches';
import type { ResolvedStatblock } from '../../../statblocks/model/resolvedTypes';
import { withHeaderFields } from '../../../statblocks/model/templateHeader';
import { deepEqual } from '../../../statblocks/notes/listIdentity';
import { shownRecord } from './playerAccess.ts';
import type { CheckedEdit, EditInputs } from './statblockChecks.ts';
import type { DrawnStatblock } from './statblockSheet.ts';

/**
 * The property of a character's note that lists the links its player wrote (`"[[Suspects]]"`). A
 * note does not say who wrote a line of it, so Atlas writes a player's links down in the same write
 * that brings them: a link listed here never opens a note, one that is not is the GM's.
 */
export const PLAYER_LINKS_KEY = 'atlas-player-links';

/** The links in a value of a note, in its texts and its keys at any depth. */
function linksIn(value: unknown, found: Set<string> = new Set()): Set<string> {
  if (typeof value === 'string') for (const target of noteLinkTargets(value)) found.add(target);
  if (Array.isArray(value)) for (const item of value) linksIn(item, found);
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      linksIn(key, found);
      linksIn(item, found);
    }
  }
  return found;
}

/** Every link standing in what a player was sent of a statblock, its long texts whole and the abilities' names as the note writes them. */
function linksSent({ statblock, texts, names }: DrawnStatblock): Set<string> {
  const found = linksIn(statblock);
  for (const target of names?.values() ?? []) found.add(target);
  for (const { bytes } of texts) linksIn(new TextDecoder().decode(bytes), found);
  return found;
}

/**
 * The links of a character's sheet the GM wrote, which its player may open: each stands in what the
 * player is sent, and whole in one text of the note the player may see or of the template, and is not
 * among the player's own (`PLAYER_LINKS_KEY`). A link that only comes about as texts are put together
 * (a pattern around a value, two entries of a list) stands whole nowhere, so it is nobody's.
 */
export function sheetLinks(resolved: ResolvedStatblock, drawn: DrawnStatblock): string[] {
  const { template, fields: record } = resolved;
  if (template === null || drawn.statblock === null) return [];
  const own = linksIn(record[PLAYER_LINKS_KEY]);
  const written = linksIn(shownRecord(record, template, withHeaderFields(template).fields));
  linksIn(template.layout.blocks, written);
  return [...linksSent(drawn)].filter((target) => written.has(target) && !own.has(target));
}

/** The note's values once a checked edit is in. */
function recordAfter(record: Readonly<Record<string, unknown>>, checked: CheckedEdit): Record<string, unknown> {
  const after: Record<string, unknown> = { ...record };
  delete after[PLAYER_LINKS_KEY];
  for (const { key, cleared, value } of checked.written) {
    for (const old of cleared) delete after[old];
    if (value === undefined) delete after[key];
    else after[key] = value;
  }
  return after;
}

/**
 * A checked edit with the links it brings written down as the player's (`PLAYER_LINKS_KEY`), in the
 * same write. The values it leaves are read, not what the player sent: two entries they add one after
 * another may be one link in the note. A link of the GM's they were sent stays the GM's wherever they
 * move it; one of the player's no value holds any more is taken off the list.
 */
export function withPlayerLinks(checked: CheckedEdit, inputs: EditInputs, sent: DrawnStatblock): CheckedEdit {
  const { resolved } = inputs;
  const read = inputs.read({ key: PLAYER_LINKS_KEY });
  if (!resolved || read === undefined || checked.patches.length === 0) return checked;
  const gms = new Set(sheetLinks(resolved, sent));
  const listed = [...linksIn(read.value)];
  const brought = [...linksIn(checked.written.map((each) => each.value))].filter((target) => !gms.has(target));
  if (listed.length === 0 && brought.length === 0) return checked;
  const standing = linksIn(recordAfter(resolved.fields, checked));
  const next = [...new Set([...listed.filter((target) => standing.has(target)), ...brought])].map((target) => `[[${target}]]`);
  const value = next.length === 0 ? undefined : next;
  if (deepEqual(read.value, value)) return checked;
  return { patches: [...checked.patches, ...fieldPatches(PLAYER_LINKS_KEY, read, value)], written: [...checked.written, { key: PLAYER_LINKS_KEY, cleared: [], value }] };
}
