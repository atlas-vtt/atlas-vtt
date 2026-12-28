import { abilityLinkTarget, ASSET_CAPS, bookText, MAX_SHEET_TEXT, TEXT_MIME_TYPE, type AssetRef, type SheetText } from '../../protocol/index.ts';
import { ASSET_USES, type AssetStoring } from '../assets/assetUses.ts';
import { openingOf } from './bookTexts.ts';
import { textForPlayers } from '../../../services/noteText/noteText';

/** A text of a sheet as players fetch it whole: its reference, and the bytes it is stored as. */
export interface SheetTextAsset {
  readonly ref: AssetRef;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** A text cut to what one asset holds, never inside a character of two units. */
const withinAsset = (text: string): string => (text.length > ASSET_CAPS.text ? text.slice(0, ASSET_CAPS.text).replace(/[\ud800-\udbff]$/, '') : text);

/** A text as players read it: without the GM's comments (a template's own words may hold one too), cleaned as a book's text. */
export const sheetTextOf = (value: string): string => bookText(withinAsset(textForPlayers(value, 'a statblock')), ASSET_CAPS.text) ?? '';

/**
 * The whole texts a drawn statblock names by hash. Hashing takes a promise, so a statblock is drawn
 * twice: the first time names every text longer than its opening (`wanted`), the texts are hashed
 * (`hashed`), and the second time each such text carries its reference. A text whose reference is
 * not known yet is sent as its opening alone.
 */
export class SheetTexts {
  readonly wanted = new Set<string>();
  /** The links this drawing asked the text of (`linkedText`). */
  readonly links = new Set<string>();
  /** What the names of the abilities and spells drawn link, by the target a page knows each by (`abilityLinkTarget`). */
  readonly names = new Map<string, string>();

  constructor(
    private readonly refs: ReadonlyMap<string, AssetRef> = new Map(),
    private readonly linked: ReadonlyMap<string, string> = new Map(),
  ) {}

  /** The text an ability's name links (`abilityLink`) as it was read before this drawing; empty where it was not. */
  linkedText(link: string): string {
    this.links.add(link);
    return this.linked.get(link) ?? '';
  }

  /** What the name of an ability links (`abilityLink`), which the player's sheet shows as its words; nothing for a name that is no link. */
  nameLinks(list: string, key: string, link: string | null): void {
    if (link !== null) this.names.set(abilityLinkTarget(list, key), link);
  }

  /** A text as the sheet carries it: its opening cut at a word, and the whole text by hash where it is longer. */
  of(value: string): SheetText {
    const text = sheetTextOf(value);
    const opening = openingOf(text, MAX_SHEET_TEXT);
    if (opening === text) return { opening };
    this.wanted.add(text);
    const whole = this.refs.get(text);
    return whole === undefined ? { opening } : { opening, whole };
  }

  /** The texts this drawing wanted whole, each hashed and ready to serve (with its stored id where `stored` keeps it), by text; one of more than an asset holds is left out. */
  async hashed(stored?: AssetStoring): Promise<Map<string, SheetTextAsset>> {
    const assets = new Map<string, SheetTextAsset>();
    for (const text of this.wanted) {
      // A copy the hash can take: `encode` names no particular buffer type.
      const bytes = new TextEncoder().encode(text).slice();
      if (bytes.length > ASSET_CAPS.text) continue;
      const ref = (await stored?.refOf(bytes, TEXT_MIME_TYPE, ASSET_USES.text)) ?? null;
      // A text the store does not keep goes as its opening alone.
      if (ref !== null) assets.set(text, { ref, bytes });
    }
    return assets;
  }
}
