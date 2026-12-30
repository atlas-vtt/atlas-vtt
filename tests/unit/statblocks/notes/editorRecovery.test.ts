// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COALESCE_MS, NoteFieldWriter } from '../../../../src/app/statblocks/notes/NoteFieldWriter';
import type { NotePatch } from '../../../../src/app/statblocks/notes/patchTypes';
import { NOTE, NOTE_TEXT, noteHarness, type NoteHarness } from './noteHarness';

const hp = (base: number, next: number): NotePatch => ({ op: 'set', path: ['hp'], base, next });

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
});
