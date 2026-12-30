import { describe, expect, it } from 'vitest';
import type { CutChoice } from '../../src/cutOut/cutChoice';
import type { BookDraft, Crop } from '../../src/scanJob/book/bookDraft';
import { cropKey } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { BAT, book } from '../scanJob/bookSaveSupport';

const MARKED: CutChoice = { marks: [{ keep: true, radius: 3, points: [20, 20, 30.5, 31] }, { keep: false, radius: 1.5, points: [60, 61] }] };

/** A draft whose token an import made of `made`, and whose square is `crop` now. */
function imported(made: Crop, crop: Crop): BookDraft {
  const draft = draftReducer(book(), { type: 'addToken', name: 'Bat', crop });
  const of = { kind: 'token' as const, id: draft.tokens[0]!.id };
  return { ...draft, library: [{ of, tokenId: 'a1', imagePath: 'art/Bat.webp', made: { art: cropKey(made), name: 'Bat', statblockPath: null } }] };
}

const reread = (file: unknown, draft: BookDraft): BookDraft => parseDraft(JSON.stringify(file), draft.pdf.sha256)!;
/** The file as an older version writes it again: squares of a page and a place alone. */
const olderFile = (file: unknown): unknown => JSON.parse(JSON.stringify(file, (key, value: unknown) => (key === 'cut' ? undefined : value)));

describe('cuts an older version dropped from a draft', () => {
  it('come back with their corrections, from what the import made', () => {
    const crop = { ...BAT, cut: MARKED };
    const draft = imported(crop, crop);
    expect(reread(olderFile(draftFile(draft)), draft).tokens[0]!.crop).toEqual(crop);
    const plain = imported({ ...BAT, cut: {} }, { ...BAT, cut: {} });
    expect(reread(olderFile(draftFile(plain)), plain).tokens[0]!.crop.cut).toEqual({});
  });

  it('come back with no more strokes than a draft may hold', () => {
    const stroke = { keep: true, radius: 1, points: Array.from({ length: 12_000 }, () => 40) };
    const crop = { ...BAT, cut: { at: { x: 40, y: 40 }, marks: [stroke, stroke] } };
    const draft = imported(crop, crop);
    expect(reread(olderFile(draftFile(draft)), draft).tokens[0]!.crop.cut).toEqual({ at: { x: 40, y: 40 }, marks: [stroke] });
  });

  it('stay away where the user turned the background back on', () => {
    const draft = imported({ ...BAT, cut: MARKED }, BAT);
    expect(reread(draftFile(draft), draft).tokens[0]!.crop).toEqual(BAT);
  });

  it('are none for a square that was moved since, or was never cut', () => {
    const moved: Crop = { page: BAT.page, rect: [30, 30, 94, 94] };
    const one = imported({ ...BAT, cut: MARKED }, moved);
    expect(reread(olderFile(draftFile(one)), one).tokens[0]!.crop).toEqual(moved);
    const other = imported(BAT, BAT);
    expect(draftFile(other)).toMatchObject({ tokens: [{ crop: BAT }] });
    expect(JSON.stringify(draftFile(other))).not.toContain('"cut"');
    expect(reread(draftFile(other), other).tokens[0]!.crop).toEqual(BAT);
  });
});
