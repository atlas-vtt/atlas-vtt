import type { ReleaseNote } from '../../changelog/types';
import { compareVersions, isNewerRelease, isReleaseVersion, releaseBaseVersion } from '../../changelog/version';
import type { UpdatePart } from './updateParts';

/** What a part's page shows: its notes first, then under "Earlier versions" the rest it brings along. */
export interface ShownNotes {
  readonly main: readonly ReleaseNote[];
  readonly earlier: readonly ReleaseNote[];
}

/** The notes a part brings that belong to what is installed: a beta build's own pending notes, and releases up to it. */
function installedNotes(part: UpdatePart): readonly ReleaseNote[] {
  const base = releaseBaseVersion(part.installed);
  return part.notes.filter((note) => note.version === part.installed
    || (base !== null && isReleaseVersion(note.version) && compareVersions(note.version, base) <= 0));
}

/** The releases above the installed one, up to the published one, from notes read off the part's repository. */
export function waitingNotes(notes: readonly ReleaseNote[], installed: string, published: string): ReleaseNote[] {
  return notes.filter((note) => isNewerRelease(note.version, installed) && compareVersions(note.version, published) <= 0);
}

/**
 * `waiting`: the releases read from its repository (`fetched`, already cut to `waitingNotes`); `updated`: every release
 * above the acknowledged one, or only the installed one where none was acknowledged; otherwise the installed release.
 */
export function shownNotes(part: UpdatePart, fetched: readonly ReleaseNote[] | null): ShownNotes {
  const installed = installedNotes(part);
  if (part.status === 'waiting') return { main: fetched ?? [], earlier: installed };
  const { acknowledged } = part;
  const isMain = part.status === 'updated'
    ? (note: ReleaseNote): boolean => (acknowledged === null ? note.version === part.installed : compareVersions(note.version, acknowledged) > 0)
    : (note: ReleaseNote): boolean => note.version === part.installed;
  return { main: installed.filter(isMain), earlier: installed.filter((note) => !isMain(note)) };
}
