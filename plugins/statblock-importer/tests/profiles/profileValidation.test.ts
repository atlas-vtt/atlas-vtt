import { describe, expect, it } from 'vitest';
import { parseProfile } from '../../src/profiles/profileValidation';
import { profileFixture, variantFixture } from './profileFixtures';

function problemsOf(input: unknown): readonly string[] {
  return parseProfile(input).problems;
}

describe('reading profile validation', () => {
  it('reads a valid profile into a fresh object', () => {
    const input = profileFixture();
    const parsed = parseProfile(JSON.parse(JSON.stringify(input)));
    expect(parsed.problems).toEqual([]);
    expect(parsed.readOnly).toBe(false);
    expect(parsed.profile).toEqual(input);
  });

  it('refuses keys the format does not have, at the top and inside', () => {
    expect(problemsOf({ ...profileFixture(), notes: 'A goblin is a small creature.' })[0]).toMatch(/keys a reading profile does not have \(notes\)/);
    expect(problemsOf(profileFixture({ variants: [{ ...variantFixture(), text: 'x' } as never] }))[0]).toMatch(/variants\[0\]/);
  });

  it('holds every string to the size of a label, so no book text fits in', () => {
    const sentence = 'it climbs walls as easily as it walks';
    expect(problemsOf(profileFixture({ recognise: { fonts: [], labels: [sentence], minScore: 0.8 } }))[0]).toMatch(/recognise\.labels\[0\]: is longer than a label/);
    expect(problemsOf(profileFixture({ meaningHints: [{ label: `hp|${sentence}`, meaning: 'hit-points' }] }))[0]).toMatch(/longer than a label/);
    expect(problemsOf(profileFixture({ variants: [variantFixture({ entries: [{ head: sentence, target: null }] })] }))[0]).toMatch(/longer than a label/);
    expect(problemsOf(profileFixture({ variants: [variantFixture({ slots: [{ look: 'x', nth: 0, reader: { pattern: `{0} ${sentence}`, fields: [{ label: 'tier', type: 'number' }] } }] })] }))[0]).toMatch(/more text than a label/);
    expect(problemsOf(profileFixture({ name: 'n'.repeat(61) }))[0]).toMatch(/name/);
    expect(problemsOf(profileFixture({ variants: [variantFixture({ start: sentence })] }))[0]).toMatch(/variants\[0\]\.start: is not a look/);
    expect(problemsOf(profileFixture({ recognise: { fonts: [sentence], labels: [], minScore: 0.8 } }))[0]).toMatch(/is not a font name/);
    expect(problemsOf(profileFixture({ variants: [variantFixture({ slots: [{ look: 'x', nth: 0, target: { label: 'kind', type: 'text' }, shape: 'caps|words|goblin' }] })] }))[0]).toMatch(/is not a line shape/);
    expect(problemsOf(profileFixture({ glyphs: [{ font: 'Slab', code: 1, text: 'a long text' }] }))[0]).toMatch(/glyphs\[0\]\.text/);
    expect(problemsOf(profileFixture({ recognise: { fonts: [], labels: Array.from({ length: 201 }, (_, index) => `l${index}`), minScore: 0.8 } }))[0]).toMatch(/more than 200/);
  });

  it('refuses label patterns outside the syntax and readers whose captures have no hint', () => {
    expect(problemsOf(profileFixture({ recognise: { fonts: [], labels: ['(a+)+$'], minScore: 0.8 } }))[0]).toMatch(/recognise\.labels\[0\]/);
    expect(problemsOf(profileFixture({ variants: [variantFixture({ slots: [{ look: 'x', nth: 0, reader: { pattern: 'Tier {0} {3}', fields: [{ label: 'tier', type: 'number' }] } }] })] }))[0]).toMatch(/number its captures/);
    expect(problemsOf(profileFixture({ variants: [variantFixture({ slots: [{ look: 'x', nth: 0, reader: { pattern: 'Tier {0} {type}', fields: [{ label: 'tier', type: 'number' }] } }] })] }))[0]).toMatch(/only numbered fields/);
  });

  it('checks ids, versions, variant references and art', () => {
    expect(problemsOf(profileFixture({ id: 'Moss Layout' }))[0]).toMatch(/^id:/);
    expect(problemsOf(profileFixture({ fieldOrder: [{ variant: 'z', labels: [] }] }))[0]).toMatch(/variants/);
    expect(problemsOf(profileFixture({ art: { placements: ['beneath' as never], tolerance: 24 } }))[0]).toMatch(/art\.placements/);
    expect(problemsOf({ format: 'atlas-template', version: 1 })).toEqual(['This is not a reading profile.']);
  });

  it('reads a profile of a newer format read-only, dropping what it does not know', () => {
    const parsed = parseProfile({ ...profileFixture(), version: 2, curves: [1, 2, 3] });
    expect(parsed.problems).toEqual([]);
    expect(parsed.readOnly).toBe(true);
    expect(parsed.profile && 'curves' in parsed.profile).toBe(false);
  });
});
