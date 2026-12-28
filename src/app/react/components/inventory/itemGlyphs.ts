import type { DefaultSlot } from '../../../online/protocol/index';

/**
 * The pictures of items and slots, in the order they stand on their sheet
 * (`assets/inventory/item-glyphs.webp`, eleven a row): the figures of the players' page.
 */
export const ITEM_GLYPHS = [
  'mainHand', 'offHand', 'ammunition', 'armour', 'head', 'neck', 'cloak', 'body', 'hands', 'belt', 'feet',
  'ring', 'group-consumable', 'group-valuables', 'group-gear', 'group-companions', 'group-magical', 'group-worn', 'scroll', 'book', 'food', 'weapon-axe',
  'weapon-bow', 'weapon-crossbow', 'weapon-dagger', 'weapon-hammer', 'weapon-mace', 'weapon-polearm', 'weapon-sling', 'weapon-spear', 'weapon-staff', 'weapon-torch', 'weapon-wand',
] as const;
export type ItemGlyphName = (typeof ITEM_GLYPHS)[number];

const SLOT_GLYPHS: Readonly<Record<DefaultSlot, ItemGlyphName>> = {
  'main-hand': 'mainHand', 'off-hand': 'offHand', ammunition: 'ammunition', armour: 'armour', head: 'head', neck: 'neck', cloak: 'cloak',
  body: 'body', hands: 'hands', belt: 'belt', feet: 'feet', 'ring-1': 'ring', 'ring-2': 'ring',
};

/** The pack: what neither name nor kind says more of, and a slot of the player's own. */
const PACK: ItemGlyphName = 'group-gear';

export const slotGlyph = (slot: string): ItemGlyphName => (Object.hasOwn(SLOT_GLYPHS, slot) ? SLOT_GLYPHS[slot as DefaultSlot] : PACK);

const WORDS: readonly (readonly [RegExp, ItemGlyphName])[] = [
  [/\b(cross ?bows?|bolts?)\b/i, 'weapon-crossbow'],
  [/\b(long|short)?bows?\b|\barrows?\b/i, 'weapon-bow'],
  [/\bslings?\b/i, 'weapon-sling'],
  [/\b(daggers?|knife|knives|dirks?|stilettos?)\b/i, 'weapon-dagger'],
  [/\b(battle|great|hand|war|throwing|double)? ?axes?\b|\bhatchets?\b|\btomahawks?\b/i, 'weapon-axe'],
  [/\b(war ?)?hammers?\b|\bmauls?\b/i, 'weapon-hammer'],
  [/\b(maces?|(great)?clubs?|cudgels?|flails?|morning ?stars?)\b/i, 'weapon-mace'],
  [/\b(spears?|lances?|tridents?|javelins?|pikes?)\b/i, 'weapon-spear'],
  [/\b(polearms?|halberds?|glaives?)\b/i, 'weapon-polearm'],
  [/\b(wands?|rods?)\b/i, 'weapon-wand'],
  [/\b(quarter)?staff\b|\bstaves\b/i, 'weapon-staff'],
  [/\b(torch|torches|lanterns?|lamps?)\b/i, 'weapon-torch'],
  [/\b(quivers?|ammunition)\b/i, 'ammunition'],
  [/\b(shields?|bucklers?)\b/i, 'offHand'],
  [/\b(long|short|great|broad|bastard|arming)? ?(swords?|blades?)\b|\b(sabres?|sabers?|rapiers?|scimitars?|falchions?|cutlass(es)?|katanas?|weapons?)\b/i, 'mainHand'],
  [/\b(armou?r|mail|breastplates?|cuirass)\b/i, 'armour'],
  [/\b(helms?|helmets?|hats?|hoods?|caps?|crowns?|circlets?)\b/i, 'head'],
  [/\b(amulets?|necklaces?|pendants?|torcs?|periapts?)\b/i, 'neck'],
  [/\b(cloaks?|capes?|mantles?)\b/i, 'cloak'],
  [/\b(robes?|tunics?|clothes|clothing|shirts?|vests?|garments?)\b/i, 'body'],
  [/\b(gloves?|gauntlets?|bracers?)\b/i, 'hands'],
  [/\b(belts?|girdles?|sashes|sash)\b/i, 'belt'],
  [/\b(boots?|shoes?|sandals?|slippers?)\b/i, 'feet'],
  [/\brings?\b/i, 'ring'],
  [/\b(scrolls?|maps?|letters?)\b/i, 'scroll'],
  [/\b(books?|tomes?|spellbooks?|grimoires?|manuals?)\b/i, 'book'],
  [/\b(food|rations?|provisions?|bread|loaf|loaves|cheese|meat|jerky|sausages?|biscuits?|hardtack|meals?|apples?|fruit)\b/i, 'food'],
  [/\b(potions?|elixirs?|tonics?|draughts?|philters?|consumables?|herbs?|salves?|poisons?)\b/i, 'group-consumable'],
  [/\b(gems?|jewels?|jewell?ery|diamonds?|rubies|ruby|emeralds?|pearls?|valuables?|treasure|art objects?|trade goods?)\b/i, 'group-valuables'],
  [/\b(horses?|ponies|pony|mules?|mounts?|companions?|animals?|hounds?|dogs?)\b/i, 'group-companions'],
  [/\b(wondrous|magic|magical|arcane|enchanted|relics?|artifacts?|artefacts?)\b/i, 'group-magical'],
  [/\b(worn|wearables?|apparel)\b/i, 'group-worn'],
];

const glyphOf = (text: string | null): ItemGlyphName | undefined => (text === null ? undefined : WORDS.find(([word]) => word.test(text))?.[1]);

/** The picture of an item: what its name says it is, else what its kind says, else the pack. */
export const itemGlyph = ({ name, type }: { readonly name: string; readonly type: string | null }): ItemGlyphName => glyphOf(name) ?? glyphOf(type) ?? PACK;

/** The picture of a kind of item. */
export const kindGlyph = (kind: string): ItemGlyphName => glyphOf(kind) ?? PACK;

const isHeld = (glyph: ItemGlyphName): boolean => glyph === 'mainHand' || glyph === 'offHand' || glyph.startsWith('weapon-');

/** Whether an item looks made for a slot. Any item goes into any slot: this only says which are offered first. */
export function suitsSlot(item: { readonly name: string; readonly type: string | null }, slot: string): boolean {
  const glyph = itemGlyph(item);
  return slot === 'main-hand' || slot === 'off-hand' ? isHeld(glyph) : glyph === slotGlyph(slot);
}
