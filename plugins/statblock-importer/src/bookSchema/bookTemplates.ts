import type { RandomSource } from '../atlasModel/statblocks/model/templateIds';
import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { kindTemplate } from './kindTemplate';
import { planOf } from './propertyPlan';
import { kindsOf } from './schemaKinds';
import type { SchemaBlock } from './schemaTypes';
import { keysOf, type KeptKeys } from './templateKeys';
import { writeStatblock, type SchemaStatblock } from './writeStatblock';

/** The book's schema as Atlas templates, one for each kind of statblock it prints, and every statblock's values under their keys. */

export interface BookTemplates {
  readonly templates: readonly StatblockTemplate[];
  /** In the order of the blocks given; `template` is the index of its kind's. */
  readonly statblocks: readonly (SchemaStatblock & { readonly template: number })[];
  /** The key of every property, to be kept with the book and handed in at the next reading: a saved note goes on finding its values. */
  readonly keys: KeptKeys;
}

export function bookTemplates(name: string, blocks: readonly SchemaBlock[], kept: KeptKeys = {}, random: RandomSource = Math.random): BookTemplates {
  const statblocks: (SchemaStatblock & { readonly template: number })[] = [];
  const keys: Record<string, string> = { ...kept };
  const templates = kindsOf(blocks).map((members, template) => {
    const own = members.flatMap((at) => blocks[at] ?? []);
    const plan = planOf(own);
    const named = keysOf(plan, keys);
    for (const [property, key] of named) keys[property] = key;
    const written = own.map((block) => writeStatblock(block, plan, named));
    members.forEach((at, index) => {
      const statblock = written[index];
      if (statblock) statblocks[at] = { ...statblock, template };
    });
    return kindTemplate(template === 0 ? name : `${name} ${template + 1}`, own, written.map((each) => each.fields), plan, named, random);
  });
  return { templates, statblocks, keys };
}
