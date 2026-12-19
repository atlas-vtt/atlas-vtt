/**
 * The invented creatures of the synthetic test book. Every name and sentence is invented for these
 * tests; nothing is taken from a published book.
 */

export type Run =
  | { readonly font: 'bold' | 'regular' | 'italic' | 'numbers'; readonly text: string }
  | { readonly font: 'pua' | 'unmapped'; readonly digits: string };

export type Line = readonly Run[];

export interface Creature {
  readonly name: string;
  readonly lines: readonly Line[];
}

function stats(armor: number, hp: number, speed: number): Line {
  return [{ font: 'numbers', text: `Armor ${armor} \u00b7 Hit Points ${hp} \u00b7 Speed ${speed}` }];
}

function tier(digits: string, kind: string): Line {
  return [{ font: 'italic', text: 'Tier ' }, { font: 'pua', digits }, { font: 'italic', text: ` ${kind}` }];
}

function rank(digits: string): Line {
  return [{ font: 'italic', text: 'Rank ' }, { font: 'unmapped', digits }];
}

function feature(name: string, text: string): Line {
  return [{ font: 'bold', text: `${name}. ` }, { font: 'regular', text }];
}

export const CREATURES: Readonly<Record<string, Creature>> = {
  mireLurker: { name: 'MIRE LURKER', lines: [tier('1', 'Skulk'), rank('3'), stats(12, 18, 20), feature('Sticky Hide', 'Weapons that hit it stay stuck.'), feature('Sink', 'It hides under still water.')] },
  glassWyrmling: { name: 'GLASS WYRMLING', lines: [tier('2', 'Bruiser'), rank('4'), stats(15, 27, 30), feature('Prism Breath', 'A cone of split light.'), feature('Brittle', 'Thunder deals double damage.')] },
  lanternEel: { name: 'LANTERN EEL', lines: [tier('2', 'Ranged'), rank('5'), stats(11, 14, 40), feature('Lure', 'Its light draws the curious.'), feature('Shock', 'A jolt through wet ground.'), feature('Slip Away', 'It leaves any grapple at will.'), feature('Glow', 'It lights the water around it.')] },
  thornbackBoar: { name: 'THORNBACK BOAR', lines: [tier('3', 'Bruiser'), rank('6'), stats(14, 33, 40), feature('Gore', 'A charge that knocks prone.')] },
  bogWisp: { name: 'BOG WISP', lines: [tier('1', 'Minion'), rank('7'), stats(13, 6, 50), feature('Flicker', 'It vanishes in bright light.')] },
  stoneToad: { name: 'STONE TOAD', lines: [tier('4', 'Solo'), rank('8'), stats(17, 45, 20), feature('Heavy Leap', 'It lands with a tremor.')] },
  cinderHare: { name: 'CINDER HARE', lines: [tier('2', 'Skulk'), rank('9'), stats(13, 11, 60), feature('Ember Trail', 'Its tracks smoulder.'), feature('Bolt', 'It doubles its speed once.'), feature('Ash Coat', 'Fire does not harm it.'), feature('Burrow', 'It digs through loose soil.')] },
  ashMothSwarm: { name: 'ASH MOTH SWARM', lines: [[{ font: 'italic', text: 'Tier ' }, { font: 'pua', digits: '3' }, { font: 'italic', text: ' Horde (' }, { font: 'pua', digits: '10' }, { font: 'italic', text: '/HP)' }], rank('0'), stats(10, 22, 30), feature('Smother', 'The swarm puts out every flame it covers.')] },
  reedStrider: { name: 'REED STRIDER', lines: [tier('1', 'Support'), rank('2'), stats(12, 9, 50), feature('Water Walk', 'It runs on still water.')] },
  saltGolem: { name: 'SALT GOLEM', lines: [tier('4', 'Bruiser'), rank('1'), stats(18, 52, 20), feature('Brine Fist', 'A slam that dries the throat.')] },
  copperBeetle: { name: 'COPPER BEETLE', lines: [tier('1', 'Minion'), rank('5'), stats(16, 5, 30), feature('Green Shell', 'Acid slides off it.')] },
  moonHeron: { name: 'MOON HERON', lines: [tier('3', 'Leader'), rank('6'), stats(13, 30, 60), feature('Silver Call', 'Allies who hear it stand firm.')] },
};

/** The introduction of page 1 (left column), broken into lines by hand so the hyphen cases are exact. */
export const INTRODUCTION: readonly string[] = [
  'The marsh folk carry their bright fire-',
  'proof lanterns on long poles of ash wood,',
  'and every fire-proof lantern in a village',
  'is lit well before the long and shad-',
  'owed paths through the reeds are walked.',
  'A shadowed path is never taken alone',
  'by anyone after the first of the moon-',
  'lit hours of the evening have begun.',
];

/** The right column of page 1: plain lore without breaks. */
export const LORE: readonly string[] = [
  'The reeds grow taller than a rider and',
  'hide the water from every careless eye.',
  'Travellers keep to the raised causeways',
  'that the old builders set in the mud.',
  'Most of the creatures in this book live',
  'along those causeways, and some of them',
  'have learned to wait where the stones',
  'end and the soft ground begins again.',
];

/** Line-end hyphens the introduction holds, and how the book's own words decide them. */
export const HYPHENS = [
  { left: 'fire', right: 'proof', decision: 'keep' },
  { left: 'shad', right: 'owed', decision: 'join' },
  { left: 'moon', right: 'lit', decision: 'unsure' },
] as const;

/** Captions set beside the art, in a font used for nothing else. */
export const CAPTIONS = ['Mire lurker, drawn from life', 'Tracks on the thornback trail', 'A salt golem at rest'] as const;

export const FOOTER = 'Invented Bestiary';
export const WATERMARK = 'Prepared for Test Reader, order 0000';
export const PASTEBOARD = 'PASTEBOARD COPY';
export const HIDDEN = 'hidden layer text';
