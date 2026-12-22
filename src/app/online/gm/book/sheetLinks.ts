import { noteLinkTargets } from '../../../services/noteLinkTargets';
import type { DrawnStatblock } from './statblockSheet.ts';

/** The links in a value, in its texts and its keys at any depth. */
function linksIn(value: unknown, found: Set<string>): void {
  if (typeof value === 'string') for (const target of noteLinkTargets(value)) found.add(target);
  else if (Array.isArray(value)) for (const item of value) linksIn(item, found);
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      linksIn(key, found);
      linksIn(item, found);
    }
  }
}

/**
 * The links in what a player was sent of a statblock, its long texts whole, each by what it is known
 * by on their page, with what it names. The name of an ability goes out as plain words, so what it
 * links is known by the ability (`abilityLinkTarget`) and named to nobody.
 */
export function sheetLinks({ statblock, texts, names }: DrawnStatblock): readonly (readonly [known: string, target: string])[] {
  const written = new Set<string>();
  linksIn(statblock, written);
  for (const { bytes } of texts) linksIn(new TextDecoder().decode(bytes), written);
  return [...[...written].map((target) => [target, target] as const), ...names ?? []];
}
