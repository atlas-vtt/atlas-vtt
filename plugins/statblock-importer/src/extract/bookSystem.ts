import type { CollectionSummary } from '../atlas/atlasLibrary';
import { roleTemplateIds, type GameSystem, type StatblockRole } from '../atlas/gameSystems';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { DraftPdf } from '../book/pdfRecord';
import type { ReadInto } from '../scanJob/reading/statblockReader';
import type { BookStore } from '../store/bookStore';
import type { CreateMode } from './extractionState';

/**
 * The game system a Book is read for, where the user chose one after it was read: one of Atlas's systems, each kind of
 * statblock read into the template of one of its kinds; one template every statblock is read into (the user's own, or
 * any where Atlas names no systems); or another system, whose kinds are each read into the template that reads most of
 * them and whose Import makes a template named after the Book.
 */
export type SystemChoice =
  | { readonly kind: 'system'; readonly systemId: string }
  | { readonly kind: 'template'; readonly templateId: string }
  | { readonly kind: 'another' };

export const ANOTHER_SYSTEM: SystemChoice = { kind: 'another' };

export function sameChoice(a: SystemChoice | undefined, b: SystemChoice | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a.kind === 'system') return b.kind === 'system' && a.systemId === b.systemId;
  if (a.kind === 'template') return b.kind === 'template' && a.templateId === b.templateId;
  return b.kind === 'another';
}

const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** A choice as a file keeps it, read as untrusted data; `null` where it is none. */
export function systemChoiceOf(value: unknown): SystemChoice | null {
  if (!isPlainRecord(value)) return null;
  if (value.kind === 'system') return isId(value.systemId) ? { kind: 'system', systemId: value.systemId } : null;
  if (value.kind === 'template') return isId(value.templateId) ? { kind: 'template', templateId: value.templateId } : null;
  return value.kind === 'another' ? ANOTHER_SYSTEM : null;
}

/** What a Book's templates are worked out from besides its choice. */
export interface ReadingSources {
  /** Atlas's systems; `null` from an Atlas that names none. */
  readonly systems: readonly GameSystem[] | null;
  /** The collection the Book imports into; `null` where Atlas names none. */
  readonly collection: CollectionSummary | null;
  /** The templates there are; `null` before they are read, when every template a kind names counts. */
  readonly templates: readonly { readonly id: string }[] | null;
}

/**
 * The kinds of statblock a Book read for `system` is read as: those of the collection it imports into where that
 * collection is of the system and one of its kinds' templates is there, since that is where the user set the kinds
 * they write; else the system's.
 */
function kindsOf(system: GameSystem, { collection, templates }: ReadingSources): readonly StatblockRole[] {
  const own = collection?.systemId === system.id ? collection.roles : null;
  const there = (role: StatblockRole): boolean => templates?.some((template) => template.id === role.templateId) ?? true;
  return own?.some(there) ? own : system.roles;
}

/** The templates a Book is read into for `choice`; a system Atlas does not name now, and no choice, read into every template. */
export function readInto(choice: SystemChoice | null, sources: ReadingSources): ReadInto {
  if (choice?.kind === 'template') return [choice.templateId];
  const system = choice?.kind === 'system' ? sources.systems?.find((each) => each.id === choice.systemId) : undefined;
  return system ? roleTemplateIds(kindsOf(system, sources)) : null;
}

/**
 * The template the Draft's notes name where a statblock names none of its own: the chosen one; for a system, the one of
 * the templates it is read into that most of the Book was read into, else the first; none for another system, whose
 * template the Import makes; and where nothing was chosen, or the system is not named now, the one the reading took (`read`).
 */
export function bookTemplateOf(choice: SystemChoice | null, sources: ReadingSources, read: string | null): string | null {
  if (choice?.kind === 'template') return choice.templateId;
  if (choice?.kind === 'another') return null;
  const into = readInto(choice, sources);
  if (!into) return read;
  return read !== null && into.includes(read) ? read : into[0] ?? read;
}

/** How a Draft first makes its template: a chosen one with a field for every key it lacks, else one made from the Book. */
export function openingMode(templateId: string | null): CreateMode {
  return templateId === null ? 'new' : 'extended';
}

/** What a Book's choice is kept by: the Book's entry. */
export interface SystemMemory {
  /** The Book's own choice; `undefined` where it has none. */
  readonly chosen: () => SystemChoice | undefined;
  readonly choose: (choice: SystemChoice) => void;
}

/** The Book's choice as its entry keeps it. */
export function storedSystem(books: Pick<BookStore, 'entry' | 'choose'>, pdf: DraftPdf): SystemMemory {
  return { chosen: () => books.entry(pdf.sha256)?.system, choose: (choice) => void books.choose(pdf, choice) };
}
