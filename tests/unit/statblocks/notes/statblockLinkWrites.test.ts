// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { isLinkWrite, patchForLink, rememberLinkWrite } from '../../../../src/app/services/statblockLinkWrites';
import { NoteFieldWriter } from '../../../../src/app/statblocks/notes/NoteFieldWriter';
import type { NotePatch } from '../../../../src/app/statblocks/notes/patchTypes';
import { NOTE, NOTE_TEXT, noteHarness, type NoteHarness } from './noteHarness';

const picture = (next: string): NotePatch[] => [{ op: 'set', path: ['image'], base: 'art/warden.webp', next }];

let harness: NoteHarness;

beforeEach(() => { harness = noteHarness({ [NOTE]: NOTE_TEXT }); });
afterEach(() => { NoteFieldWriter.release(harness.app); });

it('knows the text an open editor saves after a link wrote into it, and not an edit typed after it', async () => {
  const view = harness.open(NOTE);

  await patchForLink(harness.app, NOTE, () => picture('art/hag.webp'));

  expect(isLinkWrite(harness.app, NOTE, view.editor.getValue())).toBe(true);
  view.editor.type(view.editor.getValue().replace('hp: 14', 'hp: 15'));
  expect(isLinkWrite(harness.app, NOTE, view.editor.getValue())).toBe(false);
});

it('knows the file a link wrote to disk, and not the note as it was before', async () => {
  await patchForLink(harness.app, NOTE, () => picture('art/hag.webp'));

  expect(harness.files.get(NOTE)).toContain('image: art/hag.webp');
  expect(isLinkWrite(harness.app, NOTE, harness.files.get(NOTE)!)).toBe(true);
  expect(isLinkWrite(harness.app, NOTE, NOTE_TEXT)).toBe(false);
});

it('remembers nothing for a link that changed nothing in the note', async () => {
  await patchForLink(harness.app, NOTE, () => []);

  expect(isLinkWrite(harness.app, NOTE, NOTE_TEXT)).toBe(false);
});

it('knows a write another part of a link made, once it is remembered', async () => {
  const view = harness.open(NOTE);
  await NoteFieldWriter.forApp(harness.app).write(NOTE, [{ op: 'set', path: ['portrait'], base: undefined, next: 'art/hag.webp' }]);

  await rememberLinkWrite(harness.app, NOTE);

  expect(isLinkWrite(harness.app, NOTE, view.editor.getValue())).toBe(true);
});
