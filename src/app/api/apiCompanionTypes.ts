import type { ApiVersion, Remove } from './apiTypes';

/** One release of a companion, as it ships its notes. */
export interface CompanionNote {
  /** `x.y.z`; a note with any other version is left out. */
  readonly version: string;
  /** `YYYY-MM-DD`. */
  readonly date?: string;
  readonly title?: string;
  /** Headings, paragraphs, bullets, bold, italic, code and `https:` links are shown; everything else as text. */
  readonly markdown: string;
}

/** What a companion tells Atlas about itself, so Atlas's updates window shows it beside Atlas. */
export interface CompanionSignIn {
  /** Its id in its manifest. */
  readonly id: string;
  /** `owner/name` on GitHub, where its manifest and CHANGELOG.md are read. */
  readonly repository: string;
  /** The oldest API it works with. */
  readonly needsApi: ApiVersion;
  /** A picture as a data URL (`data:image/…`), so it needs no network. */
  readonly icon?: string;
  /** Its notes, newest first, as it ships them. */
  readonly notes: readonly CompanionNote[];
}

export interface CompanionsApi {
  /**
   * Shows the companion in Atlas's updates window: its notes, whether a newer release is out, and whether it needs a
   * newer Atlas. Name, author and installed version are read from its manifest in Obsidian. Signing in again with the
   * same id replaces the first; the first one's `Remove` then does nothing. Call it once Atlas announces its API.
   */
  readonly signIn: (companion: CompanionSignIn) => Remove;
}
