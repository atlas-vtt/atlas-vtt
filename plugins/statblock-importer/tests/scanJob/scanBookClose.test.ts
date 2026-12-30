import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { BoxReading } from '../../src/scanJob/reading/statblockReader';
import { ART, BAT, book, bytesOf } from './bookSaveSupport';
import { bookOver, gate } from './scanBookSupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** Long enough for an autosave asked for to have written. */
function aMoment(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 30));
}

const TWO_ARTS = book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: BAT } });

function heldPictures(): { readonly picture: () => Promise<ArrayBuffer>; readonly asked: ReturnType<typeof vi.fn>; readonly drawing: ReturnType<typeof gate> } {
  const drawing = gate();
  const asked = vi.fn();
  return {
    asked,
    drawing,
    picture: async () => {
      asked();
      await drawing.wait;
      return bytesOf('png');
    },
  };
}

describe('a book forgotten', () => {
  it('while it saves: the save stops before its next file, and its draft is not written again', async () => {
    const held = heldPictures();
    const { book: scan, drafts, vault } = bookOver(TWO_ARTS, { picture: held.picture });
    scan.edit({ type: 'setFolder', folder: 'Monsters' });
    await scan.flush();
    const saving = scan.save();
    await vi.waitFor(() => expect(held.asked).toHaveBeenCalled());
    const forgotten = scan.forget();
    held.drawing.open();
    await Promise.all([saving, forgotten]);
    await aMoment();
    expect([await drafts.read(TWO_ARTS.pdf.sha256), held.asked.mock.calls.length, [...vault.files.keys()]]).toEqual([null, 1, []]);
  });

  it('while a box is read: what it reads is not added, and no draft is written', async () => {
    const reading = gate();
    let answer: BoxReading = { fields: {}, doubts: [] };
    const { book: scan, drafts, store } = bookOver(TWO_ARTS, {
      readBox: async () => {
        await reading.wait;
        return answer;
      },
    });
    const adding = scan.readBox('statblock-1', { page: 2, rect: [36, 72, 300, 400] });
    await scan.forget();
    answer = { fields: { name: 'Gnoll' }, doubts: [] };
    reading.open();
    await adding;
    scan.edit({ type: 'toggle', id: 'statblock-1' });
    await aMoment();
    expect([await drafts.read(TWO_ARTS.pdf.sha256), store.getState().draft]).toEqual([null, TWO_ARTS]);
  });
});

describe('a book closed with its job', () => {
  it('stops its save before the next file, writes the draft with what the save wrote, and takes no change after', async () => {
    const held = heldPictures();
    const { book: scan, drafts, store } = bookOver(TWO_ARTS, { picture: held.picture });
    const saving = scan.save();
    await vi.waitFor(() => expect(held.asked).toHaveBeenCalled());
    const closed = scan.close();
    held.drawing.open();
    await Promise.all([saving, closed]);
    scan.edit({ type: 'toggle', id: 'statblock-1' });
    await aMoment();
    const written = await drafts.read(TWO_ARTS.pdf.sha256);
    expect(written?.saved.map((file) => file.path)).toEqual(['Bestiary/art/Aboleth.png']);
    expect([held.asked.mock.calls.length, store.getState().draft?.statblocks[0]?.included, store.getState().saving]).toEqual([1, true, { kind: 'idle' }]);
  });
});
