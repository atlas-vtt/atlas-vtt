/** A companion Atlas's makers publish: its repository is Atlas's to name, never the one it hands in. */
export interface OfficialCompanion {
  readonly repository: string;
  /** Short, as it stands beside Atlas. */
  readonly name: string;
}

const OFFICIAL = new Map<string, OfficialCompanion>([
  ['atlas-books', { repository: 'atlas-vtt/atlas-books', name: 'Books' }],
  ['atlas-yassify', { repository: 'atlas-vtt/atlas-yassify', name: 'Yassify' }],
]);

export function officialCompanion(id: string): OfficialCompanion | null {
  return OFFICIAL.get(id) ?? null;
}
