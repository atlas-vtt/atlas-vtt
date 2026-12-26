import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CURRENT_API } from '../../../src/app/api/apiVersion';
import { isReleaseVersion } from '../../../src/app/changelog/version';
import { version } from '../../../package.json';
import { lostSince, pluginApiTypes } from '../../helpers/pluginApiTypes';

/**
 * The API as each released version offered it. Plugins in users' vaults are built against these, so a record is never
 * edited: what fails here is changed in `src/app/api`, by keeping the old way beside the new one.
 */
const RECORDS = 'tests/fixtures/pluginApi';
const RELEASED = readdirSync(RECORDS).filter((file) => file.endsWith('.d.ts'));
const currentRecord = `${RECORDS}/${CURRENT_API.major}.${CURRENT_API.minor}.d.ts`;
const now = pluginApiTypes((file) => readFileSync(file, 'utf8'));

describe('the plugin API only adds', () => {
  it.each(RELEASED)('a plugin built against %s still works', (file) => {
    expect(lostSince(readFileSync(`${RECORDS}/${file}`, 'utf8'), now)).toEqual([]);
  });

  it.runIf(existsSync(currentRecord))('an addition raises the minor of CURRENT_API in apiVersion.ts, and leaves the released record alone', () => {
    expect(now).toBe(readFileSync(currentRecord, 'utf8'));
  });

  it.runIf(isReleaseVersion(version) && !existsSync(currentRecord))('a release has its API on record: run this file once and commit the record it writes', async () => {
    await expect(now).toMatchFileSnapshot(`../../../${currentRecord}`);
  });
});

describe('what counts as a loss', () => {
  const api = (tokens: string, change = 'readonly name?: string; readonly art?: string'): string => `
    export interface Change { ${change} }
    export interface Provider { readonly id: string; readonly open: (id: string) => void }
    export interface AtlasApi { readonly tokens: { ${tokens} } }`;
  const list = 'readonly list: () => readonly string[];';
  const update = 'readonly update: (id: string, change: Change) => void;';
  const provide = 'readonly provide: (provider: Provider) => void;';
  const released = api(list + update + provide);

  it('is a call that is gone, wants more or answers with less, and a setting nothing reads any more', () => {
    expect(lostSince(released, api(update + provide))).toContain('AtlasApi.tokens.list is gone');
    expect(lostSince(released, api(`${list} readonly update: (id: string, change: Change, why: string) => void; ${provide}`))).toHaveLength(1);
    expect(lostSince(released, api(`readonly list: () => readonly string[] | null; ${update}${provide}`))).toHaveLength(1);
    expect(lostSince(released, api(list + update + provide, 'readonly name?: string'))).toEqual(['AtlasApi.tokens.update(change).art is gone']);
    expect(lostSince(released, api(`${list} readonly update: (id: string) => void; ${provide}`))).toEqual(['AtlasApi.tokens.update(change) is gone']);
    expect(lostSince(released, released.replace('readonly id: string;', 'readonly id: string; readonly close: () => void;'))).toHaveLength(1);
  });

  it('is no loss to add a call, an optional setting or an optional argument', () => {
    const more = api(`${list} readonly update: (id: string, change: Change, why?: string) => void; ${provide} readonly remove: (id: string) => void;`, 'readonly name?: string; readonly art?: string; readonly ring?: string');
    expect(lostSince(released, more)).toEqual([]);
  });

  it('is found inside an answer, a list, a union and a mapped type', () => {
    const nested = (row: string, change = "keyof Row"): string => `
      export interface Row { ${row} }
      export interface AtlasApi {
        readonly later: () => Promise<readonly Row[]>;
        readonly either: (what: { readonly kind: 'row'; readonly row: { readonly note?: string } } | null) => void;
        readonly change: (change: { readonly [K in ${change}]?: Row[K] }) => void;
      }`;
    const full = nested('readonly id: string; readonly note?: string');
    expect(lostSince(full, full)).toEqual([]);
    expect(lostSince(full, nested('readonly id: string'))).toContain('AtlasApi.later().note is gone');
    expect(lostSince(full, full.replace('readonly row: { readonly note?: string }', 'readonly row: object'))).toEqual(['AtlasApi.either(what).row.note is gone']);
    expect(lostSince(full, nested('readonly id: string; readonly note?: string', "Exclude<keyof Row, 'note'>"))).toEqual(['AtlasApi.change(change).note is gone']);
  });

  it('is found at each place a type is used', () => {
    const twice = (second: string): string => `
      export interface Row { readonly note?: string; readonly up?: Row }
      export interface AtlasApi { readonly first: () => Row; readonly second: () => ${second} }`;
    expect(lostSince(twice('Row'), twice('{ readonly up?: Row }'))).toEqual(['AtlasApi.second().note is gone']);
  });

  it('is no loss to name a type, to build one on another, or to drop a name nothing uses', () => {
    const named = `
      export interface Named { readonly name?: string }
      export interface Change extends Named { readonly art?: string }
      export interface TokensApi { ${list + update} readonly provide: (provider: { readonly id: string; readonly open: (id: string) => void }) => void }
      export interface AtlasApi { readonly tokens: TokensApi }`;
    expect(lostSince(released, named)).toEqual([]);
  });

  it('holds a method to its parameters as it does a function property', () => {
    const typed = (parameter: string): string => pluginApiTypes(() => `export interface AtlasApi { add(id: ${parameter}): void }`);
    expect(lostSince(typed('string | number'), typed('string'))).toHaveLength(1);
    expect(lostSince(typed('string'), typed('string | number'))).toEqual([]);
  });
});
