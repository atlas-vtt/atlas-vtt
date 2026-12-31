// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COALESCE_MS, NoteFieldWriter } from '../../../../src/app/statblocks/notes/NoteFieldWriter';
import type { NotePatch } from '../../../../src/app/statblocks/notes/patchTypes';
import { NOTE, NOTE_TEXT, noteHarness, type NoteHarness } from './noteHarness';

const hp = (base: number, next: number): NotePatch => ({ op: 'set', path: ['hp'], base, next });
const ac = (base: number, next: number): NotePatch => ({ op: 'set', path: ['ac'], base, next });

let harness: NoteHarness;
let writer: NoteFieldWriter;

beforeEach(() => {
  vi.useFakeTimers();
  harness = noteHarness({ [NOTE]: NOTE_TEXT });
  writer = NoteFieldWriter.forApp(harness.app);
});

afterEach(() => {
  NoteFieldWriter.release(harness.app);
  vi.useRealTimers();
});

/** Another device's version of the note arrives, as a sync writes it. */
function deliver(text: string): void {
  harness.files.set(NOTE, text);
  harness.vaultEvents.trigger('modify', harness.app.vault.getFileByPath(NOTE));
}

async function writeToDisk(patch: NotePatch): Promise<void> {
  const outcome = writer.write(NOTE, [patch]);
  await vi.advanceTimersByTimeAsync(COALESCE_MS);
  expect((await outcome).backend).toBe('vault');
}

describe('a closed editor’s text once its file has moved on', () => {
  it('is not written over a note changed back after Obsidian saved the editor and it closed', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    await vi.advanceTimersByTimeAsync(0);
    await view.save();
    harness.close(view);
    await writeToDisk(hp(15, 14));
    expect(harness.files.get(NOTE)).toBe(NOTE_TEXT);

    await writer.flushAll();

    expect(harness.files.get(NOTE)).toBe(NOTE_TEXT);
  });

  it('is not written over a note changed back by a sync after another tab saved the text', async () => {
    const first = harness.open(NOTE);
    const second = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    const text = first.editor.getValue();
    harness.close(first);
    second.editor.type(text);
    await second.save();
    harness.close(second);
    deliver(NOTE_TEXT);

    await writer.flushAll();

    expect(harness.files.get(NOTE)).toBe(NOTE_TEXT);
  });

  it('is not written over a renamed note changed back after its editor saved', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    const moved = 'Bestiary/Bog Warden.md';
    harness.files.set(moved, harness.files.get(NOTE)!);
    harness.files.delete(NOTE);
    const oldPath = view.file!.path;
    view.file!.path = moved;
    harness.vaultEvents.trigger('rename', view.file, oldPath);
    await view.save();
    harness.close(view);
    harness.files.set(moved, NOTE_TEXT);
    harness.vaultEvents.trigger('modify', harness.app.vault.getFileByPath(moved));

    await writer.flushAll();

    expect(harness.files.get(moved)).toBe(NOTE_TEXT);
  });

  it('is still written to a note renamed while its editor was open, where the close’s save did not get through', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    const moved = 'Bestiary/Bog Warden.md';
    harness.files.set(moved, harness.files.get(NOTE)!);
    harness.files.delete(NOTE);
    view.file!.path = moved;
    harness.vaultEvents.trigger('rename', view.file, NOTE);
    harness.close(view);

    await writer.flushAll();

    expect(harness.files.get(moved)).toBe(NOTE_TEXT.replace('hp: 14', 'hp: 15'));
  });

  it('is still written where the editor closed with its save not through and a sync wrote the same bytes', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    view.editor.type(`${view.editor.getValue()}A last word.\n`);
    harness.close(view);
    deliver(NOTE_TEXT);

    await writer.flushAll();

    expect(harness.files.get(NOTE)).toBe(`${NOTE_TEXT.replace('hp: 14', 'hp: 15')}A last word.\n`);
  });
});

describe('two tabs of one note, neither saved as it closed', () => {
  it('leave the text of the one written to last', async () => {
    const [first, second] = [harness.open(NOTE), harness.open(NOTE)];
    await writer.write(NOTE, [hp(14, 15)]);
    second.editor.text = first.editor.getValue();
    harness.close(first);
    await writer.write(NOTE, [hp(15, 16)]);
    harness.close(second);

    await writer.flush(NOTE, true);

    expect(harness.files.get(NOTE)).toBe(NOTE_TEXT.replace('hp: 14', 'hp: 16'));
  });

  it('leave what was typed or taken back in the later one too', async () => {
    const [first, second] = [harness.open(NOTE), harness.open(NOTE)];
    await writer.write(NOTE, [hp(14, 15)]);
    harness.close(first);
    second.editor.type(`${NOTE_TEXT}Vulnerable to fire.\n`);
    await writer.write(NOTE, [ac(12, 13)]);
    harness.close(second);

    await writer.flush(NOTE, true);

    expect(harness.files.get(NOTE)).toBe(`${NOTE_TEXT.replace('ac: 12', 'ac: 13')}Vulnerable to fire.\n`);
  });

  it.each([['still open', false], ['closed too', true]])('leave a value set back in the later one, %s', async (_, closes) => {
    const [first, second] = [harness.open(NOTE), harness.open(NOTE)];
    await writer.write(NOTE, [hp(14, 15)]);
    second.editor.text = first.editor.getValue();
    harness.close(first);
    await writer.write(NOTE, [hp(15, 14)]);
    if (closes) harness.close(second);

    await writer.flushAll();

    expect(harness.files.get(NOTE)).toBe(NOTE_TEXT);
  });

  it('leave a change whose own save failed beside what the note got when it was opened again', async () => {
    const first = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    first.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(writer.flush(NOTE, true)).rejects.toThrow('disk full');
    harness.close(first);
    const second = harness.open(NOTE);
    await writer.write(NOTE, [ac(12, 13)]);
    harness.close(second);

    await writer.flush(NOTE, true);

    expect(harness.files.get(NOTE)).toBe(NOTE_TEXT.replace('hp: 14', 'hp: 15').replace('ac: 12', 'ac: 13'));
  });
});

describe('a saved and closed note whose file cannot be read for a moment', () => {
  it('keeps what was written to it since', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    await vi.advanceTimersByTimeAsync(0);
    await view.save();
    harness.close(view);
    await writeToDisk(hp(15, 14));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(harness.app.vault.read).mockRejectedValueOnce(new Error('EBUSY'));

    await writer.flushAll();
    await writer.flushAll();

    expect(harness.files.get(NOTE)).toBe(NOTE_TEXT);
  });
});

describe('a failed save tried again after its editor closed', () => {
  it('brings back no patch the editor undid, where another device changed the note', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    view.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(writer.flush(NOTE, true)).rejects.toThrow('disk full');
    view.editor.undo();
    expect(view.editor.getValue()).toBe(NOTE_TEXT);
    harness.close(view);
    const other = `${NOTE_TEXT}new paragraph from another device\n`;
    deliver(other);

    await writer.flush(NOTE, true);

    expect(harness.files.get(NOTE)).toBe(other);
  });

  it('brings back every step of a value the editor still held, in order', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    await writer.write(NOTE, [hp(15, 16)]);
    view.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(writer.flush(NOTE, true)).rejects.toThrow('disk full');
    harness.close(view);
    const other = `${NOTE_TEXT}new paragraph from another device\n`;
    deliver(other);

    await writer.flush(NOTE, true);

    expect(harness.files.get(NOTE)).toBe(other.replace('hp: 14', 'hp: 16'));
  });

  it('brings back only the steps the editor kept after one was undone', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    await writer.write(NOTE, [hp(15, 16)]);
    view.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(writer.flush(NOTE, true)).rejects.toThrow('disk full');
    view.editor.undo();
    harness.close(view);
    const other = `${NOTE_TEXT}new paragraph from another device\n`;
    deliver(other);

    await writer.flush(NOTE, true);

    expect(harness.files.get(NOTE)).toBe(other.replace('hp: 14', 'hp: 15'));
  });

  /** The writes land in an open editor, its save fails, `inEditor` happens, it closes, and `synced` arrives before the retry. */
  async function retried(start: string, steps: readonly NotePatch[], synced: string, inEditor: (view: ReturnType<NoteHarness['open']>) => void = () => undefined): Promise<string> {
    harness.files.set(NOTE, start);
    const view = harness.open(NOTE);
    for (const step of steps) await writer.write(NOTE, [step]);
    view.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(writer.flush(NOTE, true)).rejects.toThrow('disk full');
    inEditor(view);
    harness.close(view);
    deliver(synced);
    await writer.flush(NOTE, true);
    return harness.files.get(NOTE)!;
  }
  const listed = (key: string, items: readonly string[]): string => `---\nname: Marsh Warden\n${key}:\n${items.map((item) => `  - ${item}\n`).join('')}---\nA warden.\n`;
  const PARAGRAPH = 'new paragraph from another device\n';

  it.each<[string, string[], NotePatch[], string[]]>([
    ['an entry added and then moved', ['Keen', 'Hardy'], [{ op: 'insert', list: 'traits', after: 'Hardy', item: 'Sly' }, { op: 'move', list: 'traits', item: 'Sly', after: null }], ['Sly', 'Keen', 'Hardy']],
    ['a list put in order twice', ['A', 'B', 'C'], [{ op: 'move', list: 'traits', item: 'C', after: null }, { op: 'move', list: 'traits', item: 'B', after: null }], ['B', 'C', 'A']],
    ['one of two like entries taken out', ['swamp', 'swamp'], [{ op: 'remove', list: 'traits', item: 'swamp' }], ['swamp']],
  ])('brings back %s', async (_, before, steps, after) => {
    const start = listed('traits', before);
    expect(await retried(start, steps, start + PARAGRAPH)).toBe(listed('traits', after) + PARAGRAPH);
  });

  it('brings back an entry added and then edited', async () => {
    const start = '---\nname: Marsh Warden\nactions:\n  - name: Bite\n    desc: 1d4\n---\nA warden.\n';
    const text = await retried(start, [
      { op: 'insert', list: 'actions', after: { name: 'Bite', desc: '1d4' }, item: { name: 'Claw', desc: '1d6' } },
      { op: 'set', path: ['actions', 1, 'desc'], base: '1d6', next: '1d8' },
    ], start + PARAGRAPH);
    expect(text).toContain('Claw');
    expect(text).toContain('1d8');
  });

  it('brings back no undone step where the properties were left broken in the editor', async () => {
    const synced = NOTE_TEXT + PARAGRAPH;
    expect(await retried(NOTE_TEXT, [hp(14, 15)], synced, (view) => {
      view.editor.undo();
      view.editor.type(view.editor.getValue().replace('ac: ', 'ac: [unclosed '));
    })).toBe(synced);
  });

  it('puts no undone step over a value another device chose', async () => {
    const synced = NOTE_TEXT.replace('hp: 14', 'hp: 15');
    expect(await retried(NOTE_TEXT, [hp(14, 15), hp(15, 16)], synced, (view) => {
      view.editor.undo();
      view.editor.undo();
    })).toBe(synced);
  });

  it.each<[string, NotePatch[], string]>([
    ['a value set back', [hp(14, 15), hp(15, 14)], NOTE_TEXT.replace('hp: 14', 'hp: 15')],
    ['a second value set back', [hp(14, 15), ac(12, 13), ac(13, 12)], NOTE_TEXT.replace('hp: 14', 'hp: 15').replace('ac: 12', 'ac: 13')],
  ])('brings back what %s was before that was undone', async (_, steps, expected) => {
    expect(await retried(NOTE_TEXT, steps, NOTE_TEXT + PARAGRAPH, (view) => {
      view.editor.undo();
      expect(view.editor.getValue()).toBe(expected);
    })).toBe(expected + PARAGRAPH);
  });

  it('knows the step an undo leads to where the note read alike more than once', async () => {
    const view = harness.open(NOTE);
    for (const step of [ac(12, 13), hp(14, 15), hp(15, 14), hp(14, 15)]) await writer.write(NOTE, [step]);
    view.editor.undo();
    await writer.write(NOTE, [ac(13, 14)]);
    view.editor.undo();
    view.editor.undo();
    const expected = NOTE_TEXT.replace('hp: 14', 'hp: 15').replace('ac: 12', 'ac: 13');
    expect(view.editor.getValue()).toBe(expected);
    view.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(writer.flush(NOTE, true)).rejects.toThrow('disk full');
    harness.close(view);
    deliver(NOTE_TEXT + PARAGRAPH);

    await writer.flush(NOTE, true);

    expect(harness.files.get(NOTE)).toBe(expected + PARAGRAPH);
  });

  it('brings back a step undone and done again', async () => {
    expect(await retried(NOTE_TEXT, [hp(14, 15)], NOTE_TEXT + PARAGRAPH, (view) => {
      view.editor.undo();
      view.editor.redo();
    })).toBe(NOTE_TEXT.replace('hp: 14', 'hp: 15') + PARAGRAPH);
  });

  it('is over once Obsidian saved the text itself, whatever the file reads later', async () => {
    const view = harness.open(NOTE);
    await writer.write(NOTE, [hp(14, 15)]);
    view.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(writer.flush(NOTE, true)).rejects.toThrow('disk full');
    await view.save();
    await vi.advanceTimersByTimeAsync(0);
    harness.close(view);
    deliver(NOTE_TEXT);

    await writer.flush(NOTE, true);

    expect(harness.files.get(NOTE)).toBe(NOTE_TEXT);
  });
});
