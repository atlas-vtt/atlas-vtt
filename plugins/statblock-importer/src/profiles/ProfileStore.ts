import { BUILT_IN_PROFILES } from './builtIn';
import type { ProfileVault } from './profileVault';
import { isBuiltInProfileId, parseProfile } from './profileValidation';
import type { ReadingProfile } from './profileTypes';

/**
 * Reading profiles of the vault (plan §5.6). Profiles are library data, so they live in vault files
 * every sync tool carries: one JSON file `<name>.atlasprofile` each, read anywhere in the vault. The
 * id inside the file is the profile's identity (`<slug>-<6 base36>`); the path is not. Where two
 * files claim one id, the lower path holds it. A file of a newer format is used as it is; a file
 * claiming a shipped profile's id is refused. Shipped profiles come from code.
 */

export interface StoredProfile {
  readonly profile: ReadingProfile;
  /** `null` for a shipped profile. */
  readonly path: string | null;
  readonly builtIn: boolean;
  /** Written by a newer importer: used as far as this one understands it. */
  readonly readOnly: boolean;
}

export interface ProfileFileProblem {
  readonly path: string;
  readonly problems: readonly string[];
}

export class ProfileStore {
  private stored: StoredProfile[] = [];
  private fileProblems: ProfileFileProblem[] = [];

  constructor(
    private readonly vault: ProfileVault,
    private readonly builtIns: readonly ReadingProfile[] = BUILT_IN_PROFILES,
  ) {}

  /** Reads every profile file of the vault again. */
  async load(): Promise<void> {
    const stored: StoredProfile[] = [];
    const problems: ProfileFileProblem[] = [];
    for (const path of this.vault.profilePaths().sort()) {
      let parsed;
      try {
        parsed = parseProfile(JSON.parse(await this.vault.read(path)) as unknown);
      } catch {
        problems.push({ path, problems: ['The file is not JSON.'] });
        continue;
      }
      const profile = parsed.profile;
      if (!profile) problems.push({ path, problems: parsed.problems });
      else if (isBuiltInProfileId(profile.id)) problems.push({ path, problems: [`"${profile.id}" is the id of a profile that comes with the importer.`] });
      else if (stored.some((entry) => entry.profile.id === profile.id)) problems.push({ path, problems: [`Another file holds the profile "${profile.id}".`] });
      else stored.push({ profile, path, builtIn: false, readOnly: parsed.readOnly });
    }
    this.stored = stored;
    this.fileProblems = problems;
  }

  /** The vault's profiles, then the shipped ones. */
  list(): StoredProfile[] {
    return [...this.stored, ...this.builtIns.map((profile) => ({ profile, path: null, builtIn: true, readOnly: true }))];
  }

  /** Every profile a book is matched against. */
  profiles(): ReadingProfile[] {
    return this.list().map((entry) => entry.profile);
  }

  /** Files that hold no usable profile, with the reasons. */
  problems(): readonly ProfileFileProblem[] {
    return this.fileProblems;
  }

  get(id: string): StoredProfile | null {
    return this.list().find((entry) => entry.profile.id === id) ?? null;
  }
}

/** The vault's profiles read again (a profile file added since counts), then the shipped ones; the shipped ones alone where the vault's cannot be read. */
export async function currentProfiles(store: ProfileStore): Promise<readonly ReadingProfile[]> {
  try {
    await store.load();
    return store.profiles();
  } catch (error: unknown) {
    console.error('[Atlas Statblock Importer] The vault\'s reading profiles could not be read', error);
    return BUILT_IN_PROFILES;
  }
}
