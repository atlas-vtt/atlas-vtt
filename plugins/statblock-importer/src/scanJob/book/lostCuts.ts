import { cutOfKey } from '../../cutOut/cutChoice';
import { cropKey } from './bookPlan';
import { fileKey, type BookDraft, type Crop } from './bookDraft';

/**
 * Figures cut out in a draft that an older version of the plugin wrote again. It knows no cuts, and drops them from the
 * squares; what an import made of a square still says how it was cut. Without this the next import would put the printed
 * square over the figure in Atlas. A square whose background the user turned back on says so (`cut: null`), so the two are
 * told apart. Pure.
 */

type Owner = 'token' | 'art';
type Drafted = Pick<BookDraft, 'tokens' | 'statblocks' | 'saved' | 'library'>;

/** What each square was last made into, by whose it is. */
function madeOf({ saved, library }: Drafted): ReadonlyMap<string, string> {
  return new Map([...saved.map((file) => [fileKey(file.of), file.made] as const), ...library.map((token) => [fileKey(token.of), token.made.art] as const)]);
}

function eachCrop<D extends Drafted>(draft: D, change: (crop: Crop, kind: Owner, id: string) => Crop): D {
  return {
    ...draft,
    tokens: draft.tokens.map((token) => ({ ...token, crop: change(token.crop, 'token', token.id) })),
    statblocks: draft.statblocks.map((statblock) => (statblock.art?.kind === 'crop' ? { ...statblock, art: { kind: 'crop' as const, crop: change(statblock.art.crop, 'art', statblock.id) } } : statblock)),
  };
}

/** `draft` with the cuts an older version dropped; `silent` says whether a square's file says nothing of a cut, not even that there is none. */
export function withLostCuts<D extends Drafted>(draft: D, silent: (kind: Owner, id: string) => boolean): D {
  const made = madeOf(draft);
  return eachCrop(draft, (crop, kind, id) => {
    if (crop.cut || !silent(kind, id)) return crop;
    const cut = cutOfKey(made.get(fileKey({ kind, id })), cropKey(crop));
    return cut ? { ...crop, cut } : crop;
  });
}

/** `draft` for its file: a square an import cut out, and which is as printed again, says that it is not cut. */
export function sayingUncut<D extends Drafted>(draft: D): D {
  const made = madeOf(draft);
  const uncut = (crop: Crop, kind: Owner, id: string): Crop => (!crop.cut && cutOfKey(made.get(fileKey({ kind, id })), cropKey(crop)) ? Object.assign({}, crop, { cut: null }) : crop);
  return eachCrop(draft, uncut);
}
