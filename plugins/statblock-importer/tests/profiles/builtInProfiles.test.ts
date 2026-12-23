import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { isLabelSized } from '../../src/profiles/profileLimits';
import { isBuiltInProfileId, parseProfile } from '../../src/profiles/profileValidation';
import { UNLICENSED_NAMES } from '../support/unlicensedNames';
import { bookWordsOf, hintLabelsOf } from './profileTexts';

/**
 * The shipped profiles (plan §4.4): layout facts under neutral ids and names. They must validate
 * as strictly as a shared file, name no publisher, game or book (the template rule's
 * `UNLICENSED_MARKS` and the corpus books' names), and hold no string longer than a label. The
 * corpus run (`profileText.corpus.test.ts`) checks them against the books' text as well.
 */

const FOLDER = path.join(__dirname, '../../src/profiles/builtIn');

/** A shipped profile names no game at all, the licensed ones included: it holds layout facts. */
const MARKS = [...UNLICENSED_NAMES, /Wizards of the Coast/i, /Cairn/i, /\bSRD\b/i, /\b5e\b/i];

describe('shipped reading profiles', () => {
  it('validate strictly', () => {
    expect(BUILT_IN_PROFILES.length).toBeGreaterThan(0);
    for (const profile of BUILT_IN_PROFILES) {
      const parsed = parseProfile(JSON.parse(JSON.stringify(profile)));
      expect(parsed.problems, profile.id).toEqual([]);
      expect(parsed.profile, profile.id).toEqual(profile);
    }
  });

  it('carry neutral ids, file names and names, and name no publisher, game or book', () => {
    const ids = BUILT_IN_PROFILES.map((profile) => profile.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const profile of BUILT_IN_PROFILES) {
      expect(isBuiltInProfileId(profile.id)).toBe(true);
      expect(profile.id).toMatch(/^builtin:layout-[a-z]$/);
      expect(profile.name).toMatch(/^Known layout [A-Z]$/);
      const shown = [profile.id, profile.name, ...bookWordsOf(profile), ...hintLabelsOf(profile)].join('\n');
      for (const mark of MARKS) expect(mark.test(shown), `${profile.id}: ${mark.source}`).toBe(false);
    }
  });

  it('hold no string longer than a label', () => {
    for (const profile of BUILT_IN_PROFILES) for (const text of [...bookWordsOf(profile), ...hintLabelsOf(profile)]) expect(isLabelSized(text), `${profile.id}: "${text}"`).toBe(true);
  });

  it('start every file with an SPDX header and name only layout files', () => {
    const files = readdirSync(FOLDER).filter((file) => file !== 'index.ts').sort();
    expect(files).toEqual(BUILT_IN_PROFILES.map((profile) => `${profile.id.replace('builtin:', '')}.ts`).sort());
    for (const file of files) expect(readFileSync(path.join(FOLDER, file), 'utf8').startsWith('// SPDX-License-Identifier: AGPL-3.0-only\n')).toBe(true);
  });
});
