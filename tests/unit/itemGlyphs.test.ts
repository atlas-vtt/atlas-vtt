import { describe, expect, it } from 'vitest';
import { DEFAULT_SLOTS } from '../../src/app/online/protocol/index';
import { ITEM_GLYPHS, itemGlyph, slotGlyph, suitsSlot } from '../../src/app/react/components/inventory/itemGlyphs';

const thing = (name: string, type: string | null = null): { name: string; type: string | null } => ({ name, type });

describe('the pictures of items', () => {
  it('go by the name before the kind, narrow words before wide ones, and end at the pack', () => {
    expect(itemGlyph(thing('Emberwake Greataxe', 'Weapon'))).toBe('weapon-axe');
    expect(itemGlyph(thing('Crossbow'))).toBe('weapon-crossbow');
    expect(itemGlyph(thing('Emberwake', 'Primary Weapon'))).toBe('mainHand');
    expect(itemGlyph(thing('Horn of the Ninth Thaw'))).toBe('group-gear');
    expect(itemGlyph(thing('Spring water'))).toBe('group-gear');
  });

  it('has one for every slot, and the pack for a slot of the player\'s own', () => {
    for (const slot of DEFAULT_SLOTS) expect(ITEM_GLYPHS).toContain(slotGlyph(slot));
    expect(slotGlyph('7dff6148d5aa93a861f01781')).toBe('group-gear');
    expect(slotGlyph('constructor')).toBe('group-gear');
  });

  it('says what looks made for a slot', () => {
    expect(suitsSlot(thing('Quarterstaff'), 'main-hand')).toBe(true);
    expect(suitsSlot(thing('Buckler'), 'off-hand')).toBe(true);
    expect(suitsSlot(thing('Ring of the Quiet Hearth'), 'ring-2')).toBe(true);
    expect(suitsSlot(thing('Quarterstaff'), 'head')).toBe(false);
  });
});
