import { withoutComments } from '../services/noteText/noteText';
import type { LootDraw } from './lootRoller';

/** An item as players are shown it, in a book, in the log and in the player window: its texts without the comments the GM wrote for themselves. */
export function lootForPlayers(draw: LootDraw): LootDraw {
  const { type, rarity, price, description } = draw;
  const shown = (text: string): string => withoutComments(text, draw.name);
  return {
    ...draw,
    name: shown(draw.name),
    ...(type !== undefined && { type: shown(type) }),
    ...(rarity !== undefined && { rarity: shown(rarity) }),
    ...(price !== undefined && { price: shown(price) }),
    ...(description !== undefined && { description: shown(description) }),
    properties: draw.properties.map((property) => ({ ...property, label: shown(property.label), value: shown(property.value) })),
  };
}
