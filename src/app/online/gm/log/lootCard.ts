import { MAX_LOOT_DESCRIPTION, MAX_LOOT_NAME, MAX_LOOT_PROPERTIES, MAX_LOOT_VALUE, type LootCard } from '../../protocol/index.ts';
import { cutLine } from '../shownText.ts';
import { withoutComments } from '../../../services/noteText/noteText';
import type { LootDraw } from '../../../loot/lootRoller';

/** An optional text of an item, bounded and cleaned; absent where it reads as nothing. */
function text<K extends string>(key: K, value: string, max: number): Partial<Record<K, string>> {
  const shown = cutLine(value, max);
  return shown === null ? {} : ({ [key]: shown } as Record<K, string>);
}

/**
 * A handed-out item as players are sent it: the text of its card (name, rarity, type, price,
 * description and properties), cleaned and bounded, never its note or the base it was rolled from,
 * nor the comments the GM wrote for themselves in its texts.
 * Null for an item without a name that shows.
 */
export function lootCardOf(draw: LootDraw): LootCard | null {
  const shown = (text = ''): string => withoutComments(text, draw.name);
  const name = cutLine(shown(draw.name), MAX_LOOT_NAME);
  if (name === null) return null;
  const properties = draw.properties.flatMap((property) => {
    const label = cutLine(shown(property.label), MAX_LOOT_NAME);
    const value = cutLine(shown(property.value), MAX_LOOT_DESCRIPTION);
    return label === null || value === null ? [] : [{ label, value }];
  }).slice(0, MAX_LOOT_PROPERTIES);
  return {
    name, properties,
    ...text('rarity', shown(draw.rarity), MAX_LOOT_VALUE),
    ...text('type', shown(draw.type), MAX_LOOT_VALUE),
    ...text('price', shown(draw.price), MAX_LOOT_VALUE),
    ...text('description', shown(draw.description), MAX_LOOT_DESCRIPTION),
  };
}
