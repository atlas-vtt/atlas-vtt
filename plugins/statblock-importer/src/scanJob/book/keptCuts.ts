import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import { cutChoiceOf, type CutChoice } from '../../cutOut/cutChoice';
import { isString } from '../../store/fileParse';
import { fileKey, type BookDraft, type Crop, type FileOf, type TokenMade } from './bookDraft';
import { cropKey } from './cropKey';

/**
 * The figures cut out of a Book's squares, kept in a file of their own beside its draft. A version of the plugin older
 * than cuts drops them from every draft it writes, on another device or after going back to it, and with them the
 * user's brush work; the file is not its own, so it stays as it was. Such a version also takes a token made of a cut
 * square for one made of another picture, and would put the printed square over the figure in Atlas: the draft's file
 * names what each was made of by its square alone, and the cut beside that. Pure.
 */

/** Set in a draft's file by a version that knows cuts: the cuts in it are all there are. */
export const HAS_CUTS = 'knowsCuts';

type Drafted = Pick<BookDraft, 'tokens' | 'statblocks' | 'saved' | 'library'>;
type CropOwner = Extract<FileOf, { readonly kind: 'token' | 'art' }>;

const CUT_SQUARE = /^(\d+\|[-\d.,]+)(\|cut.*)$/s;

/** What a picture was made of (`cropKey`) as a draft's file says it: the square, and beside it how it was cut. */
function madeApart(made: string): { readonly made: string; readonly cut?: string } {
  const [, square, cut] = CUT_SQUARE.exec(made) ?? [];
  return square !== undefined && cut !== undefined ? { made: square, cut } : { made };
}

function tokenApart<T extends { readonly made: TokenMade }>(token: T): Omit<T, 'made'> & { readonly made: TokenMade & { readonly cut?: string } } {
  const { made: art, ...cut } = madeApart(token.made.art);
  return { ...token, made: { ...token.made, art, ...cut } };
}

/** What `made` was made of, put together again of what a file says. */
export const madeWhole = (made: string, cut: unknown): string => (isString(cut) ? made + cut : made);

/** The records of what imports made, as a draft's file keeps them. */
export const recordsApart = ({ saved, library, pending }: Pick<BookDraft, 'saved' | 'library' | 'pending'>): unknown => ({
  saved: saved.map((file) => ({ ...file, ...madeApart(file.made) })),
  library: library.map(tokenApart),
  ...(pending ? { pending: { ...pending, tokens: pending.tokens.map(tokenApart) } } : {}),
});

/** What tells a record an older version left alone from one it made anew: the token in its ring, or the file's own print. */
interface Records { readonly saved: BookDraft['saved']; readonly library: BookDraft['library'] }

function* eachMade({ saved, library }: Records): Iterable<{ readonly key: string; readonly stamp: string; readonly made: string }> {
  for (const { of, written, made } of saved) yield { key: fileKey(of), stamp: written, made };
  for (const { of, tokenId, made } of library) yield { key: fileKey(of), stamp: `${tokenId}|${made.ring ?? ''}`, made: made.art };
}

function eachCrop<D extends Drafted>(draft: D, change: (crop: Crop, of: CropOwner) => Crop): D {
  return {
    ...draft,
    tokens: draft.tokens.map((token) => ({ ...token, crop: change(token.crop, { kind: 'token', id: token.id }) })),
    statblocks: draft.statblocks.map((statblock) => (statblock.art?.kind === 'crop' ? { ...statblock, art: { kind: 'crop' as const, crop: change(statblock.art.crop, { kind: 'art', id: statblock.id }) } } : statblock)),
  };
}

const squareOf = ({ page, rect }: Crop): string => cropKey({ page, rect });

/** The text of the file the cuts of `draft` are kept in; `null` where it has none. */
export function cutsFile(draft: Drafted): string | null {
  const squares: Record<string, { readonly square: string; readonly cut: CutChoice }> = {};
  eachCrop(draft, (crop, of) => {
    if (crop.cut) squares[fileKey(of)] = { square: squareOf(crop), cut: crop.cut };
    return crop;
  });
  const made = Object.fromEntries([...eachMade(draft)].flatMap(({ key, stamp, made: whole }) => {
    const { made: square, cut } = madeApart(whole);
    return cut === undefined ? [] : [[key, { stamp, square, cut }]];
  }));
  return Object.keys(squares).length + Object.keys(made).length > 0 ? `${JSON.stringify({ version: 1, squares, made })}\n` : null;
}

function parsed(text: string): Readonly<Record<'squares' | 'made', Record<string, unknown>>> | null {
  try {
    const raw: unknown = JSON.parse(text);
    return isPlainRecord(raw) && raw.version === 1 && isPlainRecord(raw.squares) && isPlainRecord(raw.made) ? { squares: raw.squares, made: raw.made } : null;
  } catch {
    return null;
  }
}

/**
 * `draft`, written last by a version that drops cuts, with those `file` kept: each square still where it was, and each
 * record still of the token or file it was of. A square that was moved there is as that version left it, printed.
 */
export function withKeptCuts<D extends Drafted>(draft: D, file: string | null): D {
  const kept = file === null ? null : parsed(file);
  if (!kept) return draft;
  const wasMade = new Map([...eachMade(draft)].map(({ key, stamp, made }) => {
    const was = kept.made[key];
    return [key, isPlainRecord(was) && was.stamp === stamp && was.square === made ? madeWhole(made, was.cut) : made];
  }));
  const whole = eachCrop(draft, (crop, of) => {
    const was = kept.squares[fileKey(of)];
    const cut = !crop.cut && isPlainRecord(was) && was.square === squareOf(crop) ? cutChoiceOf(was.cut) : null;
    return cut ? { ...crop, cut } : crop;
  });
  return {
    ...whole,
    saved: draft.saved.map((each) => ({ ...each, made: wasMade.get(fileKey(each.of)) ?? each.made })),
    library: draft.library.map((each) => ({ ...each, made: { ...each.made, art: wasMade.get(fileKey(each.of)) ?? each.made.art } })),
  };
}
