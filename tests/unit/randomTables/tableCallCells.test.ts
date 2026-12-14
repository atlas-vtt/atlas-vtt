import { describe, expect, it } from 'vitest';
import type { LootItem } from '../../../src/app/loot/lootItem';
import { resolveCell, type CellContext } from '../../../src/app/randomTables/resultCells';
import { TABLE_LIMITS } from '../../../src/app/randomTables/tableModel';
import { seededRandom } from '../library/fakeSync';
import { item, oneRow, resolverOf } from './generatorFixtures';

const context = (notes: Record<string, string>, seed = 1, views: Record<string, LootItem[]> = {}): CellContext => ({
  resolver: resolverOf(notes, views),
  currency: 'gp',
  fromPath: 'Here.md',
  random: seededRandom(seed),
  trail: [],
  budget: { results: TABLE_LIMITS.results },
});

const GIFTS = '| d4 | Gift |\n| --- | --- |\n| 1 | a lamp |\n| 2 | a ring |\n| 3 | a sword |\n| 4 | a map |\n';
const HITS = '| d12 | Leather | Plate |\n| --- | --- | --- |\n| 1-6 | graze | clang |\n| 7-11 | cut | dent |\n| 12 | gash | crack |\n';
const giftNames = /^(a lamp|a ring|a sword|a map)$/;

describe('a link that rolls its table several times', () => {
  it('rolls it as often as the count says, the results joined with commas', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const gifts = (await resolveCell('[[3 x Gifts]]', context({ Gifts: GIFTS }, seed))).text.split(', ');
      expect(gifts).toHaveLength(3);
      for (const gift of gifts) expect(gift).toMatch(giftNames);
    }
  });

  it('rolls the count when it is dice', async () => {
    const counts = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) counts.add((await resolveCell('[[1d4 x Gifts]]', context({ Gifts: GIFTS }, seed))).text.split(', ').length);
    expect(counts).toEqual(new Set([1, 2, 3, 4]));
  });

  it('never repeats a row with unique, and stops when every row came up', async () => {
    const all = (await resolveCell('[[9 x Gifts | unique]]', context({ Gifts: GIFTS }, 7))).text.split(', ');
    expect(all.sort()).toEqual(['a lamp', 'a map', 'a ring', 'a sword']);
  });

  it('puts the separator it is given between the results', async () => {
    const text = (await resolveCell('[[2 x Gifts | sep=" and "]]', context({ Gifts: GIFTS }, 3))).text;
    expect(text.split(' and ')).toHaveLength(2);
  });

  it('reads the count from an option, the link left one Obsidian resolves', async () => {
    expect((await resolveCell('[[Gifts|times=2|unique]]', context({ Gifts: GIFTS }, 3))).text.split(', ')).toHaveLength(2);
    expect((await resolveCell('`dice: [[2 x Gifts]]`', context({ Gifts: GIFTS }, 3))).text.split(', ')).toHaveLength(2);
  });

  it('gives nothing for a count of 0', async () => {
    expect((await resolveCell('Gifts: [[0 x Gifts]].', context({ Gifts: GIFTS }))).text).toBe('Gifts: .');
  });

  it('rolls a note named as written, count and all, when there is one', async () => {
    const notes = { Gifts: GIFTS, '2 x Gifts': oneRow('a pair of boots') };
    expect((await resolveCell('[[2 x Gifts]]', context(notes))).text).toBe('a pair of boots');
  });

  it('keeps an alias an alias', async () => {
    expect((await resolveCell('[[Gifts|a gift]]', context({ Gifts: GIFTS }))).text).toMatch(giftNames);
  });

  it('marks the dice of every result where their totals stand', async () => {
    const cell = await resolveCell('Coins: [[3 x Coins]]', context({ Coins: oneRow('`2d6` gp') }));
    expect(cell.rolls).toHaveLength(3);
    for (const roll of cell.rolls) expect(cell.text.slice(roll.at, roll.at + String(roll.total).length)).toBe(String(roll.total));
  });

  it('gives no more results than the limit of one roll', async () => {
    const cell = await resolveCell('[[200 x Gifts]]', context({ Gifts: GIFTS }));
    expect(cell.text.split(', ')).toHaveLength(TABLE_LIMITS.results);
    expect(cell.stopped).toEqual(['results']);
  });

  it('draws several items of a Base view, unique among them', async () => {
    const views = { 'Loot.base#Rare': [item('Ring of Warmth', 'Rare'), item('Cloak of Elvenkind', 'Rare')] };
    const cell = await resolveCell('[[5 x Loot.base#Rare | unique]]', context({}, 2, views));
    expect(cell.items.map((drawn) => drawn.name).sort()).toEqual(['Cloak of Elvenkind', 'Ring of Warmth']);
  });
});

describe('a link with options for its roll', () => {
  it('adds a modifier to the table\'s die, past either end reading the nearest row', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      expect((await resolveCell('[[Gifts +10]]', context({ Gifts: GIFTS }, seed))).text).toBe('a map');
      expect((await resolveCell('[[Gifts|mod=-10]]', context({ Gifts: GIFTS }, seed))).text).toBe('a lamp');
    }
  });

  it('reads another column', async () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) seen.add((await resolveCell('[[Hits | col=plate]]', context({ Hits: HITS }, seed))).text);
    expect(seen).toEqual(new Set(['clang', 'dent', 'crack']));
  });

  it('keeps the link as written for a column the table lacks', async () => {
    expect((await resolveCell('[[Hits | col=Chain]]', context({ Hits: HITS }))).text).toBe('[[Hits | col=Chain]]');
  });

  it('reads the row for a number without rolling', async () => {
    expect((await resolveCell('[[Hits | at=12 | col=Plate]]', context({ Hits: HITS }))).text).toBe('crack');
    expect((await resolveCell('[[Hits | at=8]]', context({ Hits: HITS }))).text).toBe('cut');
  });

  it('rolls other dice than the table\'s own', async () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) seen.add((await resolveCell('[[Hits | roll=1d6+5]]', context({ Hits: HITS }, seed))).text);
    expect(seen).toEqual(new Set(['graze', 'cut']));
  });
});

/** A D&D-style treasure type: coins, 4 to 8 gems and one or two magic items, each from a table of its own. */
describe('a treasure type', () => {
  const GEMS = '| d6 | Gem |\n| --- | --- |\n| 1 | azurite (10 gp) |\n| 2 | hematite (10 gp) |\n| 3 | bloodstone (50 gp) |\n'
    + '| 4 | moonstone (50 gp) |\n| 5 | amethyst (100 gp) |\n| 6 | pearl (100 gp) |\n';
  const ITEMS = '| d8 | Item |\n| --- | --- |\n| 1-2 | Potion of Healing |\n| 3 | Potion of Climbing |\n| 4 | Spell Scroll (1st level) |\n'
    + '| 5 | Bag of Holding |\n| 6 | Driftglobe |\n| 7 | Rope of Climbing |\n| 8 | Wand of Magic Detection |\n';
  const notes = {
    'Treasure Type': oneRow('`(2d10)*10` gold; gems: [[1d5+3 x Gems]]; magic: [[1d2 x Magic Items II]]'),
    Gems: GEMS,
    'Magic Items II': ITEMS,
  };
  const gemNames = new Set(GEMS.split('\n').slice(2).map((line) => line.split('|')[2]?.trim()).filter(Boolean));
  const itemNames = new Set(ITEMS.split('\n').slice(2).map((line) => line.split('|')[2]?.trim()).filter(Boolean));

  it('rolls its coins, its gems and its magic items, every one named', async () => {
    const gemCounts = new Set<number>();
    const itemCounts = new Set<number>();
    for (let seed = 1; seed <= 80; seed++) {
      const cell = await resolveCell('[[Treasure Type]]', context(notes, seed));
      const match = /^(\d+) gold; gems: (.+); magic: (.+)$/.exec(cell.text);
      expect(match, cell.text).not.toBeNull();
      const [, gold, gems, items] = match!;
      expect(Number(gold) % 10).toBe(0);
      expect(Number(gold)).toBeGreaterThanOrEqual(20);
      expect(Number(gold)).toBeLessThanOrEqual(200);
      const gemList = gems!.split(', ');
      const itemList = items!.split(', ');
      for (const gem of gemList) expect(gemNames).toContain(gem);
      for (const found of itemList) expect(itemNames).toContain(found);
      gemCounts.add(gemList.length);
      itemCounts.add(itemList.length);
      expect(cell.stopped).toEqual([]);
    }
    expect(gemCounts).toEqual(new Set([4, 5, 6, 7, 8]));
    expect(itemCounts).toEqual(new Set([1, 2]));
  });
});

/** arden's Kingmaker encounter table from the feature-request forum, weighted: table links roll, monster links stay links. */
describe('a weighted encounter table', () => {
  const ENCOUNTERS = '| Weight | Encounter | Challenge |\n| --- | --- | --- |\n'
    + '| 5 | Roll on [[Zone 3]] | Varies |\n| 3 | [[6 x Zone 4#Goblins]] | Low 4 |\n| 3 | 1x [[Forest Troll]] | Low 4 |\n'
    + '| 2 | 3x [[Twigjack]] | Moderate 4 |\n| 1 | 4x [[Dire Wolf]] | Severe 4 |\n';
  const notes = {
    Encounters: ENCOUNTERS,
    'Zone 3': '| d2 | Encounter |\n| --- | --- |\n| 1 | bandits |\n| 2 | boggards |\n',
    'Zone 4': '## Goblins\n\n| d4 | Goblin |\n| --- | --- |\n| 1 | goblin archer |\n| 2 | goblin cutthroat |\n| 3 | goblin shaman |\n| 4 | goblin dog |\n',
    'Forest Troll': '# Forest Troll\n\nA statblock, not a table.\n',
  };
  const goblins = /^(goblin archer|goblin cutthroat|goblin shaman|goblin dog)$/;

  it('rolls six goblins, a zone 3 encounter or names a monster, each row in turn', async () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const text = (await resolveCell('[[Encounters]]', context(notes, seed))).text;
      if (text.startsWith('Roll on ')) {
        expect(text).toMatch(/^Roll on (bandits|boggards)$/);
        kinds.add('zone 3');
      } else if (text.includes('[[')) {
        expect(['1x [[Forest Troll]]', '3x [[Twigjack]]', '4x [[Dire Wolf]]']).toContain(text);
        kinds.add(text);
      } else {
        const rolled = text.split(', ');
        expect(rolled).toHaveLength(6);
        for (const goblin of rolled) expect(goblin).toMatch(goblins);
        kinds.add('goblins');
      }
    }
    expect(kinds).toEqual(new Set(['zone 3', 'goblins', '1x [[Forest Troll]]', '3x [[Twigjack]]', '4x [[Dire Wolf]]']));
  });
});
