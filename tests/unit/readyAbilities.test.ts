import { describe, expect, it } from 'vitest';
import { abilityLists } from '../../src/app/characters/abilities/abilityLists';
import { appendedAbility } from '../../src/app/characters/abilities/giveAbility';
import { readyAbility, readyAbilityItem } from '../../src/app/characters/abilities/readyAbility';
import type { EntryShape, StatblockTemplate, TemplateField } from '../../src/app/statblocks/model/templateTypes';
import type { RecoveryButton } from '../../src/app/recovery/recoveryTypes';

const RESTS: RecoveryButton[] = [{ id: 'r1', name: 'Short rest', rules: [] }, { id: 'r2', name: 'Long rest', rules: [] }];
const SHAPE: EntryShape = {
  textKey: 'text',
  counters: true,
  extras: [
    { key: 'casting_time', label: 'Casting time', type: 'text' },
    { key: 'level', label: 'Level', type: 'number' },
    { key: 'kind', label: 'Kind', type: 'choice', options: ['Action', 'Reaction'] },
    { key: 'reach', label: 'Reach', type: 'text' },
  ],
};

describe('an ability kept ready as a note', () => {
  it('becomes an item of the list: its text, the parts the list has, and its uses', () => {
    const note = { 'Casting Time': '1 action', level: '3', kind: 'reaction', uses: 2, recharge: 'long', source: 'Homebrew, page 12' };
    expect(readyAbilityItem(readyAbility('Second wind', note, '\nHeal **1d10**.\n'), SHAPE, RESTS)).toEqual({
      name: 'Second wind', casting_time: '1 action', level: 3, kind: 'Reaction', text: 'Heal **1d10**.', counter: { max: 2, used: 0, reset: 'r2' },
    });
  });

  it('takes no uses where the list has none, nor a choice the part does not offer', () => {
    const { counters: _counters, ...shape } = SHAPE;
    expect(readyAbilityItem(readyAbility('Lucky', { uses: 3, kind: 'Bonus' }, 'Reroll.'), shape, RESTS)).toEqual({ name: 'Lucky', text: 'Reroll.' });
  });

  it('keeps from the character what the GM wrote for themselves', () => {
    expect(readyAbility('Boon', { description: 'You see in the dark. %% it comes from the lich %%<!-- until the third night -->' }, '').text).toBe('You see in the dark.');
    expect(readyAbility('Boon', { description: 'You see in the dark.' }, 'The lich gave it.').text).toBe('You see in the dark.');
    expect(readyAbilityItem(readyAbility('Boon', { reach: '30 feet %% or more %%', secret: 'lich' }, ''), SHAPE, RESTS)).toEqual({ name: 'Boon', reach: '30 feet' });
    for (const description of ['%% GM reminder only %%', '<!-- GM reminder only -->', '<span hidden>GM reminder only</span>']) {
      expect(readyAbilityItem(readyAbility('Ring', { description }, 'Controlled by the lich.'), SHAPE, RESTS)).toEqual({ name: 'Ring' });
    }
    expect(readyAbility('Ring', { description: 'It glows. `%%` the lich %%' }, '').text).not.toContain('lich');
  });

  it('keeps it too where a property is a list: a comment left open in one item hides nothing of another, and shows nothing', () => {
    const list = ['Visible %% the lich lent it', '%% until the third night'];
    expect(readyAbility('Boon', { description: list }, '').text).toBe('Visible');
    expect(readyAbility('Boon', { description: { 'By day': list, 'By night': '30 feet' } }, '').text).toBe('By day Visible, By night 30 feet');
    const shape: EntryShape = { extras: [{ key: 'tags', label: 'Tags', type: 'text' }, { key: 'kind', label: 'Kind', type: 'choice', several: true, options: ['Action', 'Reaction', 'Lich'] }] };
    const kind = ['Action %%', 'Lich', '%% Reaction'];
    expect(readyAbilityItem(readyAbility('Boon', { tags: list, kind }, ''), shape, RESTS)).toEqual({ name: 'Boon', tags: 'Visible', kind: 'Action, Lich' });
  });
});

describe('where it goes on the statblock', () => {
  const FEATS: TemplateField = { key: 'feats', label: 'Feats', type: 'entries', entry: SHAPE, formerKeys: ['talents'] };
  const item = { name: 'Lucky' };

  it('is after the last ability of the list as the note holds it', () => {
    expect(appendedAbility(FEATS, { feats: [{ name: 'Tough' }] }, item)).toEqual([{ op: 'insert', list: 'feats', after: { name: 'Tough' }, item }]);
    expect(appendedAbility(FEATS, {}, item)).toEqual([{ op: 'insert', list: 'feats', after: null, item }]);
  });

  it('is the list whole where the last one stands twice, or its key was another', () => {
    const twice = [{ name: 'Tough' }, { name: 'Tough' }];
    expect(appendedAbility(FEATS, { feats: twice }, item)).toEqual([{ op: 'set', path: ['feats'], base: twice, next: [...twice, item] }]);
    expect(appendedAbility(FEATS, { talents: [{ name: 'Tough' }] }, item)).toEqual([
      { op: 'renameKey', from: 'talents', to: 'feats' },
      { op: 'set', path: ['feats'], base: [{ name: 'Tough' }], next: [{ name: 'Tough' }, item] },
    ]);
  });

  it('names a list by its tab, its own heading or its property, and only lists the statblock shows', () => {
    const template = {
      fields: [FEATS, { key: 'spells', label: 'Spells', type: 'entries' }, { key: 'boons', label: 'Boons', type: 'entries' }, { key: 'old', label: 'Old', type: 'entries' }],
      layout: { maxColumns: 1, blocks: [
        { id: 'a', type: 'tabs', blocks: [{ id: 'b', type: 'section', heading: 'Level 1', blocks: [{ id: 'c', type: 'entries', field: 'spells' }] }] },
        { id: 'd', type: 'entries', field: 'feats', heading: 'Talents' },
        { id: 'e', type: 'entries', field: 'boons' },
      ] },
    } as unknown as StatblockTemplate;
    expect(abilityLists(template).map(({ name, field }) => [name, field.key])).toEqual([['Level 1', 'spells'], ['Talents', 'feats'], ['Boons', 'boons']]);
  });
});
