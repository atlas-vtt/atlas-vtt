import type { App } from 'obsidian';
import { compareVersions, isReleaseVersion } from '../changelog/version';
import type { ReleaseNote } from '../changelog/types';
import { companions, type Companion, type CompanionMaker } from '../updates/companions/CompanionRegistry';
import { installedManifest } from '../updates/companions/installedManifest';
import { officialCompanion } from '../updates/companions/officialCompanions';
import type { ApiVersion, CompanionSignIn, Remove } from './apiTypes';

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Atlas is a part of the window already, never a companion of itself. */
const ATLAS_ID = 'atlas-vtt';
// GitHub's own rules for an owner and a repository's name; `..` would walk out of the raw file's path.
const REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;
const ICON = /^data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml)[;,]/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ICON = 256 * 1024;
const MAX_NOTES = 40;
const MAX_NOTE = 20_000;
const MAX_TITLE = 200;

const { freeze } = Object;
const nothing: Remove = () => undefined;

const isVersionPart = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function readApiVersion(value: unknown): ApiVersion | null {
  if (typeof value !== 'object' || value === null) return null;
  const major: unknown = Reflect.get(value, 'major');
  const minor: unknown = Reflect.get(value, 'minor');
  return isVersionPart(major) && isVersionPart(minor) ? freeze({ major, minor }) : null;
}

function readNote(value: unknown): ReleaseNote | null {
  if (typeof value !== 'object' || value === null) return null;
  const version: unknown = Reflect.get(value, 'version');
  const markdown: unknown = Reflect.get(value, 'markdown');
  const date: unknown = Reflect.get(value, 'date');
  const title: unknown = Reflect.get(value, 'title');
  if (!isReleaseVersion(version) || typeof markdown !== 'string') return null;
  return freeze({
    version,
    markdown: markdown.slice(0, MAX_NOTE),
    ...(typeof date === 'string' && DATE.test(date) ? { date } : {}),
    ...(typeof title === 'string' && title.trim() !== '' ? { title: title.trim().slice(0, MAX_TITLE) } : {}),
  });
}

/** Newest first, one per version, at most `MAX_NOTES`. */
function readNotes(value: unknown): readonly ReleaseNote[] {
  if (!Array.isArray(value)) return freeze([]);
  const notes = new Map<string, ReleaseNote>();
  for (const item of value.slice(0, MAX_NOTES * 4)) {
    const note = readNote(item);
    if (note && !notes.has(note.version)) notes.set(note.version, note);
  }
  return freeze([...notes.values()].sort((a, b) => compareVersions(b.version, a.version)).slice(0, MAX_NOTES));
}

/**
 * A sign-in as another plugin hands it in, copied and frozen so it cannot change under Atlas; null when it is none.
 * An icon that is no picture's data URL, or too large, is left out; so are notes without an `x.y.z` version.
 */
export function readCompanionSignIn(value: unknown): CompanionSignIn | null {
  try {
    if (typeof value !== 'object' || value === null) return null;
    const id: unknown = Reflect.get(value, 'id');
    const repository: unknown = Reflect.get(value, 'repository');
    const needsApi = readApiVersion(Reflect.get(value, 'needsApi'));
    const icon: unknown = Reflect.get(value, 'icon');
    if (typeof id !== 'string' || !ID.test(id) || id === ATLAS_ID || typeof repository !== 'string' || !REPOSITORY.test(repository) || !needsApi) return null;
    return freeze({
      id, repository, needsApi,
      notes: readNotes(Reflect.get(value, 'notes')),
      ...(typeof icon === 'string' && icon.length <= MAX_ICON && ICON.test(icon) ? { icon } : {}),
    });
  } catch {
    return null;
  }
}

/** Signs a companion in, where it is one and Obsidian has it installed; otherwise a `Remove` that does nothing. */
export function signInCompanion(app: App, value: unknown): Remove {
  const signIn = readCompanionSignIn(value);
  const manifest = signIn && installedManifest(app, signIn.id);
  if (!signIn || !manifest) return nothing;
  const official = officialCompanion(signIn.id);
  const maker: CompanionMaker = official ? { official: true } : { official: false, author: manifest.author || null };
  const companion: Companion = freeze({
    id: signIn.id,
    name: official?.name ?? manifest.name,
    maker,
    repository: official?.repository ?? signIn.repository,
    installed: manifest.version,
    needsApi: signIn.needsApi,
    icon: signIn.icon ?? null,
    notes: signIn.notes,
  });
  return companions.signIn(companion);
}
