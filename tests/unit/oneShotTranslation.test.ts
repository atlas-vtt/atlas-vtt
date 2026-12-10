import { afterEach, describe, expect, it } from 'vitest';
import { BUILT_IN_SYSTEM_PRESETS } from '../../src/app/gameSystems/builtInPresets';
import { DND_5E } from '../../src/app/gameSystems/presets/dnd5e';
import { translateConditions } from '../../src/app/gameSystems/translateConditions';
import { getLocale, getRequestedLocale, setLocale } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';
import { conditionName } from '../../src/app/i18n/locales/en/conditionName';

afterEach(() => setLocale('en', TRANSLATIONS));

describe('one-shot condition translation', () => {
  it('only changes unmodified built-in names and keeps their mechanics and identity', () => {
    setLocale('it-IT', TRANSLATIONS);
    const [blinded, charmed, deafened, exhaustion] = DND_5E.rules.conditions;
    const renamed = { ...charmed!, name: 'Sotto incantesimo' };
    const custom = { ...deafened!, id: 'my-deafened' };
    const edited = { ...exhaustion!, color: '#000000', valued: false };
    const result = translateConditions([blinded!, renamed, custom, edited]);
    expect(result).toEqual({
      found: 3,
      translated: 2,
      entries: [{ ...blinded, name: 'Accecato' }, renamed, custom, { ...edited, name: 'Indebolimento' }],
    });
    expect(translateConditions(result.entries).translated).toBe(0);
    expect(blinded!.name).toBe('Blinded');
  });

  it.each(Object.keys(TRANSLATIONS).filter((locale) => locale !== 'en'))(
    'covers every built-in condition for %s',
    (locale) => {
      setLocale(locale, TRANSLATIONS);
      for (const key of Object.keys(conditionName) as Array<keyof typeof conditionName>) {
        expect(TRANSLATIONS[locale]?.[key], key).toEqual(expect.any(String));
      }
      for (const preset of BUILT_IN_SYSTEM_PRESETS) {
        const original = preset.rules.conditions;
        const result = translateConditions(original);
        expect(result.found).toBe(original.length);
        expect(result.entries.map(({ id }) => id)).toEqual(original.map(({ id }) => id));
        expect(result.entries.every(({ name }) => name.length > 0)).toBe(true);
        // Some labels (e.g. French Invisible) are spelled the same in both languages.
        if (original.length > 0) expect(result.translated).toBeGreaterThan(0);
      }
    },
  );

  it('keeps the host locale when a language falls back to English', () => {
    setLocale('ja', TRANSLATIONS);
    expect(getRequestedLocale()).toBe('ja');
    expect(getLocale()).toBe('en');
    expect(translateConditions(DND_5E.rules.conditions).translated).toBe(0);
  });
});
