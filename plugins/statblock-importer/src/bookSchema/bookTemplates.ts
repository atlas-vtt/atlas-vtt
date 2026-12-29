import type { RandomSource } from '../atlasModel/statblocks/model/templateIds';
import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { kindTemplate } from './kindTemplate';
import { planOf, type PropertyPlan } from './propertyPlan';
import { kindsOf } from './schemaKinds';
import type { SchemaBlock, SchemaItem, TokenValues } from './schemaTypes';
import { keysOf, type KeptKeys } from './templateKeys';
import { withSharedNames } from './sharedNames';
import { asLines, unshown } from './sheetWords';
import { tokensOf } from './tokenValues';
import { writeStatblock, type SchemaStatblock } from './writeStatblock';

/** The book's schema as Atlas templates, one for each kind of statblock it prints, and every statblock's values under their keys. */

export interface BookTemplates {
  readonly templates: readonly StatblockTemplate[];
  /** Per template how its statblocks are set out on it. */
  readonly sheets: readonly KindSheet[];
  /** In the order of the blocks given; `template` is the index of its kind's. */
  readonly statblocks: readonly (SchemaStatblock & { readonly template: number })[];
  /** The key of every property, to be kept with the book and handed in at the next reading: a saved note goes on finding its values. */
  readonly keys: KeptKeys;
}

/** A kind's plan, whose statblocks are those at `members`. */
export interface KindSheet { readonly members: readonly number[]; readonly plan: PropertyPlan }

/** Statblocks that print what a token takes in another order than the rest of their kind ("HP 9, AC 12" beside "AC 12, HP 9") are a kind of their own: each needs its numbers as fields, in its own order. */
function plannedKinds(members: readonly number[], blocks: readonly SchemaBlock[], tokens: readonly TokenValues[]): KindSheet[] {
  const plan = planOf(members.flatMap((at) => blocks[at] ?? []), members.map((at) => tokens[at] ?? {}));
  const strays = plan.strays.flatMap((at) => members[at] ?? []);
  if (strays.length === 0 || strays.length === members.length) return [{ members, plan }];
  return [members.filter((at) => !strays.includes(at)), strays].flatMap((own) => plannedKinds(own, blocks, tokens));
}

/** How often a sheet is made anew with what it did not show as plain lines. */
const ROUNDS = 3;

/**
 * `tokens` are those the reading gave with the blocks; left out, they are found as the reading finds them. The sheets are
 * read back: a piece whose words one does not show stands on it as a plain line, in its place.
 */
export function bookTemplates(name: string, read: readonly SchemaBlock[], kept: KeptKeys = {}, random: RandomSource = Math.random, tokens: readonly TokenValues[] = tokensOf(read)): BookTemplates {
  let blocks = withSharedNames(read);
  let made = templatesOf(name, blocks, kept, random, tokens);
  for (let round = 0; round < ROUNDS; round++) {
    const missing = blocks.map((_, at) => made.unshown[at] ?? new Set<SchemaItem>());
    if (missing.every((own) => own.size === 0)) break;
    blocks = blocks.map((block, at) => asLines(block, missing[at] ?? new Set()));
    made = templatesOf(name, blocks, kept, random, tokens);
  }
  const { templates, sheets, statblocks, keys } = made;
  return { templates, sheets, statblocks, keys };
}

function templatesOf(name: string, blocks: readonly SchemaBlock[], kept: KeptKeys, random: RandomSource, tokens: readonly TokenValues[]): BookTemplates & { readonly unshown: readonly ReadonlySet<SchemaItem>[] } {
  const missing: Set<SchemaItem>[] = [];
  const statblocks: (SchemaStatblock & { readonly template: number })[] = [];
  const keys: Record<string, string> = { ...kept };
  const kinds = kindsOf(blocks).flatMap((members) => plannedKinds(members, blocks, tokens));
  const templates = kinds.map(({ members, plan }, template) => {
    const named = keysOf(plan, keys);
    for (const [property, key] of named) keys[property] = key;
    const written = members.flatMap((at, index) => {
      const block = blocks[at];
      return block ? [writeStatblock(block, index, plan, named)] : [];
    });
    members.forEach((at, index) => {
      const statblock = written[index];
      if (statblock) statblocks[at] = { ...statblock, template };
    });
    const sheet = kindTemplate(template === 0 ? name : `${name} ${template + 1}`, written.map((each) => each.fields), plan, named, random);
    members.forEach((at, index) => {
      const [block, note] = [blocks[at], written[index]];
      if (block && note) missing[at] = unshown(block, sheet, note.fields, plan.labels);
    });
    return sheet;
  });
  return { templates, sheets: kinds, statblocks, keys, unshown: missing };
}
