import { describe, expect, it, vi } from 'vitest';
import type { PlayedCharacter } from '../../../../../src/app/online/gm/book/characters.ts';
import { statblockSheet } from '../../../../../src/app/online/gm/book/statblockSheet';
import { readOnlySheetText, StatblockShare } from '../../../../../src/app/online/gm/book/statblockShare.ts';
import { readTemplateFile } from '../../../../../src/app/statblocks/library/templateFiles';
import type { ResolvedStatblock, TemplateLookup } from '../../../../../src/app/statblocks/model/resolvedTypes';
import { resolveNative } from '../../../../../src/app/statblocks/resolve/resolveStatblock';
import { resolvedOf } from './sheetKit';
import { templateOf } from '../../../statblocks/render/sheetTestKit';

vi.mock('obsidian', () => ({ TFile: class {}, normalizePath: (path: string) => path, Platform: { isDesktopApp: true, isMobile: false, isPhone: false, isMacOS: false } }));

const TEMPLATE = templateOf([{ key: 'name', label: 'Name', type: 'text' }, { key: 'speed', label: 'Speed', type: 'text' }], [{ id: 'speed001', type: 'stat', field: 'speed', look: 'run-in' }]);
const NOTE = { name: 'Ana', speed: '30 ft.' };
const PATH = 'Characters/Ana.md';

/** A template file as an author who bumped its "version" by hand publishes it, with a key no Atlas reads. */
const HAND_BUMPED = JSON.stringify({ format: 'atlas-statblock-template', ...TEMPLATE, version: 2, initiative: 'dex' });

const character = (path: string | null = PATH): PlayedCharacter => ({ key: 'ana', statblockPath: path, drawnWith: { definitions: [], resources: undefined } }) as unknown as PlayedCharacter;

/** A table's statblocks over one note, and the notes the GM was told of. */
function share(resolved: () => ResolvedStatblock | null): { share: StatblockShare; told: string[]; poll: () => Promise<void> } {
  const told: string[] = [];
  const statblocks = new StatblockShare({
    read: () => Promise.resolve(resolved()),
    write: () => Promise.resolve({ applied: [], conflicts: [], problem: null }),
    now: () => 0,
    changed: () => {},
    answered: () => {},
    owe: () => {},
    readOnly: (path) => told.push(path),
  });
  /** Asks for the character's statblock as the books' poll does, until the note was read and drawn anew. */
  const poll = async (): Promise<void> => {
    for (let round = 0; round < 10; round += 1) {
      statblocks.of(character());
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { share: statblocks, told, poll };
}

describe('a player\'s statblock whose template Atlas only reads', () => {
  it('is sent editable where the template\'s "version" is higher and it holds a key this Atlas does not read', () => {
    const file = readTemplateFile('atlas-vtt/statblock-templates/Sheet.atlastemplate', HAND_BUMPED);
    const lookup: TemplateLookup = { get: (id) => (id === TEMPLATE.id ? file.entry : null) };
    const resolved = resolveNative(PATH, { kind: 'atlas', templateId: TEMPLATE.id }, NOTE, lookup);
    expect(resolved.templateStatus).toBe('ok');
    expect(statblockSheet({ resolved, definitions: [], resources: undefined })?.editable).toBe(true);
  });

  it('tells the GM once per note that its template is missing, and again once it went missing anew', async () => {
    let status: 'ok' | 'missing' = 'missing';
    const { share: statblocks, told, poll } = share(() => resolvedOf(TEMPLATE, NOTE, status));
    await poll();
    await poll();
    expect(told).toEqual([PATH]);

    status = 'ok';
    statblocks.changed(PATH);
    await poll();
    expect(told).toEqual([PATH]);
    status = 'missing';
    statblocks.changed(PATH);
    await poll();
    expect(told).toEqual([PATH, PATH]);
  });

  it('tells nothing for a statblock the player may change', async () => {
    const { told, poll } = share(() => resolvedOf(TEMPLATE, NOTE));
    await poll();
    expect(told).toEqual([]);
  });

  it('names the note without its folder and extension', () => {
    expect(readOnlySheetText('Party/Characters/Brannoch.md')).toContain('Brannoch:');
    expect(readOnlySheetText('Brannoch.md')).toContain('Brannoch:');
  });
});
