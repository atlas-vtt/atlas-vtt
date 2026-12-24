import { afterEach, describe, expect, it } from 'vitest';
import { Menu, type App } from 'obsidian';
import { QuestIndex } from '../../src/app/campaigns/quests/QuestIndex';
import { createQuestNote, setQuestOrder, setQuestParent } from '../../src/app/campaigns/quests/questNotes';
import { questOutline } from '../../src/app/campaigns/quests/questOutline';
import { byQuestOrder, readQuest } from '../../src/app/campaigns/quests/questProperties';
import type { Quest } from '../../src/app/campaigns/quests/questTypes';
import { openQuestMenu } from '../../src/app/react/components/dashboard/quests/questMenu';
import { bookQuestOrder } from '../../src/app/online/gm/book/bookQuests';
import type { Menu as MockMenu } from '../mocks/obsidian';
import { questVault } from '../mocks/questVault';

const read = (title: string, more: Record<string, unknown> = {}): Quest =>
  readQuest({ path: `${title}.md`, basename: title, created: 1, modified: 1 }, { 'atlas-type': 'quest', campaign: 'c', ...more })!;
const sorted = (quests: readonly Quest[]): string[] => [...quests].sort(byQuestOrder).map((quest) => quest.title);

const apps: App[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) QuestIndex.release(app);
});

describe('the order of quests', () => {
  it('is the notes\' own where they name one, and as it was for notes that name none', () => {
    expect(sorted([read('B', { kind: 'side' }), read('A', { kind: 'side' }), read('Z', { kind: 'main' })])).toEqual(['Z', 'A', 'B']);
    expect(sorted([read('New'), read('Second', { order: 2 }), read('First', { order: '1' }), read('Odd', { order: 'soon' })])).toEqual(['First', 'Second', 'New', 'Odd']);
  });

  it('reads the quest one is part of from a link or a plain name, and nothing else', () => {
    expect(read('A', { parent: '[[The crown|crown]]' }).parent).toBe('The crown');
    expect(read('A', { parent: 'The crown' }).parent).toBe('The crown');
    for (const parent of [['[[X]]'], '', 7, null]) expect(read('A', { parent })).not.toHaveProperty('parent');
  });

  it('is written into the notes that need another number alone', async () => {
    const vault = questVault({ 'A.md': '---\norder: 1\n---\n', 'B.md': '---\norder: 3\n---\n', 'C.md': '---\nkind: main\n---\n' });
    const before = vault.files.get('A.md');
    await setQuestOrder(vault.app, [{ path: 'A.md', order: 1 }, { path: 'C.md' }, { path: 'B.md', order: 3 }]);
    expect(vault.files.get('A.md')).toBe(before);
    expect(vault.files.get('C.md')).toContain('order: 2');
    expect(vault.files.get('B.md')).toContain('order: 3');
  });
});

describe('quests inside quests', () => {
  it('are placed and taken out by a link in their note, and a new one starts inside', async () => {
    const quest = '---\natlas-type: quest\ncampaign: c\norder: 4\n---\n';
    const vault = questVault({ 'Q/Crown.md': quest, 'Q/Mill.md': quest });
    apps.push(vault.app);
    const index = QuestIndex.open(vault.app);
    await setQuestParent(vault.app, 'Q/Mill.md', 'Q/Crown.md');
    expect(vault.files.get('Q/Mill.md')).toContain('[[Crown]]');
    // Its place was among the quests it stood with.
    expect(vault.files.get('Q/Mill.md')).not.toContain('order');
    expect(index.parentOf(index.get('Q/Mill.md')!)?.title).toBe('Crown');
    const made = await createQuestNote(vault.app, 'Q', 'c', 'Lamp', 'side', 'Q/Mill.md');
    expect(vault.files.get(made.path)).toContain('[[Mill]]');
    await setQuestParent(vault.app, 'Q/Mill.md', null);
    expect(vault.files.get('Q/Mill.md')).not.toContain('parent');
  });

  it('stand by themselves where their parents lead in a ring', () => {
    const parents: Record<string, string> = { a: 'b', b: 'a', c: 'c', d: 'a' };
    expect(questOutline(['a', 'b', 'c', 'd', 'e'], (quest) => parents[quest]).map(({ quest, depth }) => `${depth}${quest}`)).toEqual(['0a', '0b', '0c', '0d', '0e']);
  });

  it('go to players after the quest they are part of, and tell nothing of one the GM hides', () => {
    const quests = [read('Crown', { status: 'active' }), read('Mill', { status: 'open' }), read('Plot', { status: 'hidden' }), read('Clue', { status: 'open' }), read('Ferry', { status: 'done' }), read('Old', { status: 'done' })];
    const parents: Record<string, string> = { Mill: 'Crown', Clue: 'Plot', Ferry: 'Crown' };
    const shown = bookQuestOrder(quests, (quest) => quests.find((other) => other.title === parents[quest.title]));
    expect(shown.map(({ quest, parent }) => [quest.title, parent?.title])).toEqual([['Crown', undefined], ['Mill', 'Crown'], ['Ferry', 'Crown'], ['Clue', undefined], ['Old', undefined]]);
  });

  it('never name a parent to players where the parents lead in a ring', () => {
    const quests = [read('Crown', { status: 'open' }), read('Mill', { status: 'open' })];
    expect(bookQuestOrder(quests, (quest) => quests.find((other) => other !== quest)).map(({ quest, parent }) => [quest.title, parent])).toEqual([['Crown', undefined], ['Mill', undefined]]);
  });

  it('stand where the hidden quest they are part of would, and one that is over stands with those behind the party', () => {
    const quests = [read('Plot', { status: 'hidden' }), read('Crown', { status: 'open' }), read('Clue', { status: 'open' }), read('Trail', { status: 'done' })];
    const parents: Record<string, string> = { Clue: 'Plot', Trail: 'Plot' };
    const shown = bookQuestOrder(quests, (quest) => quests.find((other) => other.title === parents[quest.title]));
    expect(shown.map(({ quest, parent }) => [quest.title, parent])).toEqual([['Clue', undefined], ['Crown', undefined], ['Trail', undefined]]);
  });

  it('are offered as the one an open quest is part of only while they are open themselves', () => {
    const [crown, mill, old, lost] = [read('Crown', { status: 'open' }), read('Mill', { status: 'active' }), read('Old', { status: 'done' }), read('Lost', { status: 'failed' })];
    const outline = questOutline([crown, mill, old, lost], () => undefined);
    const offered = (quest: Quest): string[] => {
      openQuestMenu({} as App, { nativeEvent: { clientX: 0, clientY: 0 } } as React.MouseEvent, quest, outline, () => undefined);
      return (Menu as unknown as typeof MockMenu).shown?.items.slice(3).map((item) => item.title) ?? [];
    };
    expect(offered(crown)).toEqual(['Mill']);
    expect(offered(old)).toEqual(['Crown', 'Mill', 'Lost']);
  });
});
