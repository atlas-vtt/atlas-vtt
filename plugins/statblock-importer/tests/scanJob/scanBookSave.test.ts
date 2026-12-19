import { beforeAll, describe, expect, it, vi } from 'vitest';
import { saveStateOf } from '../../src/scanJob/book/saveState';
import { ART, book, bytesOf } from './bookSaveSupport';
import { AUTOSAVE_MS } from '../../src/store/autosave';
import { memoryVault } from './scanFixtures';
import { bookOver, gate } from './scanBookSupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe('a book saved while it is changed', () => {
  it('counts as saved as the save found it, so a change made while it wrote shows as a change since saving', async () => {
    const drawing = gate();
    const asked = vi.fn();
    const { book: scan, store } = bookOver(book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), {
      picture: async () => {
        asked();
        await drawing.wait;
        return bytesOf('png');
      },
    });
    const saving = scan.save();
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    scan.edit({ type: 'setField', id: 'statblock-3', key: 'hp', value: 9 });
    drawing.open();
    await saving;
    const { draft, step } = store.getState();
    expect([step, draft && saveStateOf(draft)]).toEqual(['saved', 'changed']);
  });

  it('counts as saved where nothing changed while it wrote', async () => {
    const { book: scan, store } = bookOver(book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }));
    await scan.save();
    const { draft } = store.getState();
    expect(draft && saveStateOf(draft)).toBe('saved');
  });
});

describe('a book\'s import', () => {
  it('has its draft record each note it wrote by the time it writes the next, so one cut off writes none of them again', async () => {
    const vault = memoryVault();
    const create = vault.create.bind(vault);
    const second = gate();
    let notes = 0;
    vault.create = async (path, text): Promise<void> => {
      if (++notes < 2) return create(path, text);
      second.open();
      return new Promise(() => undefined);
    };
    const draft = book();
    const { book: scan, drafts } = bookOver(draft, {}, vault, AUTOSAVE_MS);
    void scan.save();
    await second.wait;
    const kept = await drafts.read(draft.pdf.sha256);
    expect(kept?.saved.filter((file) => file.of.kind === 'note').map((file) => file.path)).toEqual([...vault.files.keys()]);
  });
});
