import type { RandomSource } from '../atlasModel/statblocks/model/templateIds';
import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { kindTemplate } from './kindTemplate';
import { planOf, type PropertyPlan } from './propertyPlan';
import { kindsOf } from './schemaKinds';
import type { SchemaBlock, TokenValues } from './schemaTypes';
import { keysOf, type KeptKeys } from './templateKeys';
import { withSharedNames } from './sharedNames';
import { tokensOf } from './tokenValues';
import { writeStatblock, type SchemaStatblock } from './writeStatblock';

/** The book's schema as Atlas templates, one for each kind of statblock it prints, and every statblock's values under their keys. */

export interface BookTemplates {
  readonly templates: readonly StatblockTemplate[];
  /** In the order of the blocks given; `template` is the index of its kind's. */
  readonly statblocks: readonly (SchemaStatblock & { readonly template: number })[];
  /** The key of every property, to be kept with the book and handed in at the next reading: a saved note goes on finding its values. */
  readonly keys: KeptKeys;
}

interface PlannedKind { readonly members: readonly number[]; readonly plan: PropertyPlan }

/** Statblocks that print what a token takes in another order than the rest of their kind ("HP 9, AC 12" beside "AC 12, HP 9") are a kind of their own: each needs its numbers as fields, in its own order. */
function plannedKinds(members: readonly number[], blocks: readonly SchemaBlock[], tokens: readonly TokenValues[]): PlannedKind[] {
  const plan = planOf(members.flatMap((at) => blocks[at] ?? []), members.map((at) => tokens[at] ?? {}));
  const strays = plan.strays.flatMap((at) => members[at] ?? []);
  if (strays.length === 0 || strays.length === members.length) return [{ members, plan }];
  return [members.filter((at) => !strays.includes(at)), strays].flatMap((own) => plannedKinds(own, blocks, tokens));
}

/** `tokens` are those the reading gave with the blocks; left out, they are found as the reading finds them. */
export function bookTemplates(name: string, read: readonly SchemaBlock[], kept: KeptKeys = {}, random: RandomSource = Math.random, tokens: readonly TokenValues[] = tokensOf(read)): BookTemplates {
  const blocks = withSharedNames(read);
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
    return kindTemplate(template === 0 ? name : `${name} ${template + 1}`, written.map((each) => each.fields), plan, named, random);
  });
  return { templates, statblocks, keys };
}
