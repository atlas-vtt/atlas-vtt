import { describe, expect, it } from 'vitest';
import { partyValuesOf, withPartyChanges, withReadingsNamed, type OlderReading, type StoredCharacters } from '../../src/app/campaigns/partyValues/charactersFile';
import { partyKey } from '../../src/app/campaigns/partyValues/partyKeys';
import type { HeldValue, Reading } from '../../src/app/resources/resourceTypes';

const file = (ayla: object): StoredCharacters => ({ id: 'c1', campaignId: 'c1', format: 1, characters: { ayla } });
const key = (reading: Reading): string => partyKey({ campaignId: 'c1', characterId: 'ayla', resourceKey: 'hp', reading });
const by = (reading?: Reading): OlderReading => () => reading;
const value = (current: number, max: number): HeldValue => ({ current, max });

describe('the values a campaign\'s file keeps of its characters', () => {
  it('are read from either place by the reading they name, also where an older Atlas\'s place is empty', () => {
    const beside = { hp: { 'drains:hitpoint': value(17, 31) } };
    expect(partyValuesOf(file({ readings: beside }))).toEqual({ [key('drains:hitpoint')]: value(17, 31) });
    expect(partyValuesOf(file({ resources: { hp: { ...value(12, 20), reading: 'drains:hp' } }, readings: beside })))
      .toEqual({ [key('drains:hp')]: value(12, 20), [key('drains:hitpoint')]: value(17, 31) });
  });

  it('get their name once, and keep it whatever the campaign reads by later', () => {
    const named = withReadingsNamed(file({ resources: { hp: value(12, 20) } }), by('drains:hp'));
    expect(partyValuesOf(named)).toEqual({ [key('drains:hp')]: value(12, 20) });
    expect(withReadingsNamed(named, by('drains:alt'))).toBe(named);
  });

  it('wait without a name while nobody can tell it, and stay in the file', () => {
    const waiting = file({ resources: { hp: value(12, 20) } });
    expect(withReadingsNamed(waiting, by())).toBe(waiting);
    expect(partyValuesOf(waiting)).toEqual({});
  });

  it('keep the one without a name in its place while another is written, for as long as nobody can tell it', () => {
    const waiting = file({ resources: { hp: value(12, 20) } });
    const written = withPartyChanges(waiting, new Map([[key('drains:hitpoint'), value(28, 31)]]), by());
    expect(written.characters).toEqual({ ayla: { resources: { hp: value(12, 20) }, readings: { hp: { 'drains:hitpoint': value(28, 31) } } } });
    expect(partyValuesOf(withReadingsNamed(written, by('drains:hp')))).toEqual({ [key('drains:hp')]: value(12, 20), [key('drains:hitpoint')]: value(28, 31) });
  });

  it('lie where an older Atlas looks also by the other name of its field', () => {
    const written = withPartyChanges(file({}), new Map([[key('drains:hitpoints'), value(28, 31)]]), by('drains:hp'));
    expect(written.characters).toEqual({ ayla: { resources: { hp: { ...value(28, 31), reading: 'drains:hitpoints' } } } });
  });

  it('are the older Atlas\'s where it wrote one that lies beside as well', () => {
    const edited = file({ resources: { hp: value(8, 20) }, readings: { hp: { 'drains:hp': value(12, 20) } } });
    expect(partyValuesOf(withReadingsNamed(edited, by('drains:hp')))).toEqual({ [key('drains:hp')]: value(8, 20) });
  });

  it('are written with the one an older Atlas plays by in its place, and what neither knows kept', () => {
    const before = file({ note: 'kept', resources: { hp: { ...value(12, 20), reading: 'drains:hp' }, luck: 'odd' } });
    const after = withPartyChanges(before, new Map([[key('drains:alt'), value(40, 50)]]), by('drains:alt'));
    expect(after.characters).toEqual({
      ayla: { note: 'kept', resources: { luck: 'odd', hp: { ...value(40, 50), reading: 'drains:alt' } }, readings: { hp: { 'drains:hp': value(12, 20) } } },
    });
    expect(withPartyChanges(after, new Map([[key('drains:hp'), undefined]]), by('drains:alt')).characters)
      .toEqual({ ayla: { note: 'kept', resources: { luck: 'odd', hp: { ...value(40, 50), reading: 'drains:alt' } } } });
  });
});
