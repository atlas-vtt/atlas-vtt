/** One release's notes, as Atlas bundles them and companions hand them in. */
export interface ReleaseNote {
  version: string;
  /** Publication date (YYYY-MM-DD). Beta builds carry pending notes without a date. */
  date?: string;
  title?: string;
  markdown: string;
}

export interface ReleaseBundle {
  version: string;
  releases: ReleaseNote[];
}
