import type { FrameCorrection, PrintedPlace, SchemaBlock, SchemaItem, TokenRole } from '../schemaTypes';
import { labelWords, type RoleChoice } from '../tokenValues';

/** Corrections that name a property rather than cut the page: which one is the armour, and a value typed by hand. */

type Rects = PrintedPlace['rects'];

function covered(a: Rects, b: Rects): number {
  return a.reduce((sum, [x0, y0, x1, y1]) => sum + b.reduce((own, [u0, v0, u1, v1]) => own + Math.max(0, Math.min(x1, u1) - Math.max(x0, u0)) * Math.max(0, Math.min(y1, v1) - Math.max(y0, v0)), 0), 0);
}

/** The item the marked words stand in. */
export function itemAt(block: SchemaBlock, at: PrintedPlace): SchemaItem | null {
  const share = (item: SchemaItem): number => covered(at.rects, item.places.filter((place) => place.page === at.page).flatMap((place) => place.rects));
  const best = [...block.items].sort((a, b) => share(b) - share(a))[0];
  return best && share(best) > 0 ? best : null;
}

interface Roles { readonly choices: Partial<Record<TokenRole, RoleChoice>>; readonly changed: readonly (readonly number[])[] }

/** What the user said of the roles; the last word on each counts. */
export function chosenRoles(blocks: readonly SchemaBlock[], corrections: readonly FrameCorrection[]): Roles {
  const choices: Partial<Record<TokenRole, RoleChoice>> = {};
  const changed = corrections.map(({ frame, correction }): number[] => {
    if (correction.kind !== 'role') return [];
    const block = blocks[frame];
    const item = correction.at && block ? itemAt(block, correction.at) : null;
    if (correction.at && !item) return [];
    // An entry of a list goes by its own name; the list holds more than the role.
    const named = item?.property.startsWith('entries:') === true && item.label !== null ? item.label : null;
    const choice: RoleChoice = named === null ? { labels: [], property: item?.property ?? null, said: true } : { labels: [labelWords(named)], said: true };
    choices[correction.role] = choice;
    const holds = (each: SchemaItem): boolean => (choice.property === undefined ? each.label !== null && choice.labels.includes(labelWords(each.label)) : each.property === choice.property);
    return blocks.flatMap((each, at) => (at === frame || item === null || each.items.some(holds) ? [at] : []));
  });
  return { choices, changed };
}

/** The values typed for one statblock in place of what was read there. */
export function withTyped(blocks: readonly (readonly SchemaItem[])[], corrections: readonly FrameCorrection[]): SchemaItem[][] {
  const out = blocks.map((own) => [...own]);
  for (const { frame, correction } of corrections) {
    if (correction.kind !== 'typed') continue;
    const own = out[frame];
    const at = own?.findIndex((item) => item.property === correction.property) ?? -1;
    const like = own?.[at] ?? out.flat().find((item) => item.property === correction.property);
    if (!own || !like) continue;
    const item: SchemaItem = { ...like, value: correction.text, parts: [], doubt: null, sure: true, places: at < 0 ? [] : like.places };
    own.splice(at < 0 ? own.length : at, at < 0 ? 0 : 1, item);
  }
  return out;
}
