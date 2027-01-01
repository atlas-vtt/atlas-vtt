/** A statblock template of the library. */
export interface TemplateSummary {
  readonly id: string;
  /** The name pickers show: a built-in's own, else its file's name. */
  readonly name: string;
  readonly builtIn: boolean;
}

/** What a statblock sheet draws and edits. */
export interface StatblockSheetProps {
  /** A template of the library, built-in or a vault file. */
  readonly templateId?: string;
  /**
   * A template not in the library yet, as its `.atlastemplate` file would hold it (its JSON value);
   * wins over `templateId`. A template Atlas cannot read draws no card, and the sheet says why.
   */
  readonly template?: unknown;
  /** The statblock's values, shaped as a native statblock note's properties. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Called with all the values, a copy, after every edit that changed them. */
  readonly onChange: (values: Record<string, unknown>) => void;
  /**
   * The art the card's Image block shows, where no note holds it. A click on the socket opens Atlas's
   * token panel, as beside a note, and a trash on the socket's art takes it away; Atlas writes
   * nothing and hands the choice to `onChoose`. Without it the socket shows the image value and
   * takes no clicks.
   */
  readonly art?: SheetArt;
  /**
   * Words about values, by the key of the value each is about: a template field's key, or
   * `<key>.<n>` for the value in column n (from 0) of a Table's first row. A mark on a part of a
   * value the sheet does not draw on its own shows beside that value.
   */
  readonly marks?: Readonly<Record<string, FieldMark>>;
  /** Called with a mark's key when the user accepts the value it doubts; without it a doubt has no check. */
  readonly onAccept?: (key: string) => void;
  /**
   * Called with the key of the value under the pointer whenever it changes, and with null once the
   * pointer leaves the values: a field's key (the first of a block that shows several), or
   * `<key>.<n>` over a value of a Table's first row.
   */
  readonly onHover?: (key: string | null) => void;
  /**
   * Called with a value's key when the user asks to show where it stands in the plugin's source: a
   * crosshair button beside the value under the pointer. Without it the sheet has no such button.
   */
  readonly onFix?: (key: string) => void;
}

/** A word about a value of a statblock sheet. */
export interface FieldMark {
  /** In plain words, in the user's language: the sheet shows it as it is, in the mark's tooltip. */
  readonly text: string;
  /**
   * `doubt` (also without a tone): a warning with a check that calls `onAccept`. `changed`: a small dot
   * in the muted text colour saying the plugin changed the value, with no check.
   */
  readonly tone?: 'doubt' | 'changed';
}

/** The art a statblock sheet's Image block shows, and where the token panel's choice goes. */
export interface SheetArt {
  /** Any address an image loads from (a vault resource path, a `blob:` or `data:` address); null for an empty socket. */
  readonly src: string | null;
  /** Since API 0.5: the vault path of the file `src` shows, where it shows one. Art of a library token is drawn with that token's look. */
  readonly imagePath?: string;
  /** The collection whose tokens the panel lists; Atlas's default collection without it. */
  readonly collectionId?: string;
  /** Since API 0.5: a way to art that only the plugin has, as a button over the panel's choices. `label` is shown as it is; the panel closes, then `run` is called. */
  readonly pick?: { readonly label: string; readonly run: () => void };
  readonly onChoose: (choice: ArtChoice) => void;
}

/** What the user chose in a sheet's token panel: a library token, a vault image, or no art. */
export type ArtChoice =
  | {
    readonly kind: 'token';
    readonly tokenId: string;
    /** The vault path of the token's art. */
    readonly imagePath: string;
    readonly name: string;
    /** The statblock note the token links; null for none. */
    readonly linkedNote: string | null;
  }
  | { readonly kind: 'image'; readonly path: string }
  | { readonly kind: 'remove' };

/** A sheet shown by `statblocks.sheet`. */
export interface SheetHandle {
  /** Draws the sheet with new props; values alone change in place, keeping focus and what is being typed. */
  update(props: StatblockSheetProps): void;
  /**
   * Commits a value still being typed (calling `onChange`), then takes the sheet out of its element.
   * Calling it again, or after Atlas unloaded, does nothing.
   */
  destroy(): void;
}
