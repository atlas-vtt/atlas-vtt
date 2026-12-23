import type { CollectionSummary } from '../atlas/atlasLibrary';
import { roleTemplateIds, type GameSystem, type StatblockRole } from '../atlas/gameSystems';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { DraftPdf } from '../book/pdfRecord';
import type { ReadInto } from '../scanJob/reading/statblockReader';
import type { BookStore } from '../store/bookStore';
import type { CreateMode } from './extractionState';

/**
 * The game system a Book is read for, which the user chooses before it is read: one of Atlas's systems, each kind of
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

/** What a Book may be read for now: Atlas's systems (`null` from an Atlas that names none) and the templates. */
export interface SystemOffer {
  readonly systems: readonly GameSystem[] | null;
  readonly templates: readonly { readonly id: string }[];
}

/** Whether `offer` holds `choice`: a system Atlas names, a template there is, or another system, always there. */
export function offers(offer: SystemOffer, choice: SystemChoice): boolean {
  if (choice.kind === 'system') return offer.systems?.some((system) => system.id === choice.systemId) ?? false;
  if (choice.kind === 'template') return offer.templates.some((template) => template.id === choice.templateId);
  return true;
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

/** Atlas's collections as the default choice looks at them. */
export interface CollectionsNow {
  readonly collections: () => readonly CollectionSummary[];
  readonly defaultCollection: () => string | null;
}

/** The game system of Atlas's default collection, where an Import puts a Book's tokens unless the user chooses another; `null` for none. */
export function collectionSystem(library: CollectionsNow | null): string | null {
  if (!library) return null;
  try {
    const id = library.defaultCollection();
    return library.collections().find((collection) => collection.id === id)?.systemId ?? null;
  } catch {
    return null;
  }
}

/** What a Book's choice is kept by: the Book's entry, and the choice the next Book is offered first. */
export interface SystemMemory {
  /** The Book's own choice; `undefined` where it has none. */
  readonly chosen: () => SystemChoice | undefined;
  /**
   * The choice offered first, among what `offer` holds: the Book's own, else the system of Atlas's default collection,
   * else the one the last Book was read for; `undefined` where none of them is offered.
   */
  readonly offered: (offer: SystemOffer, library: CollectionsNow | null) => SystemChoice | undefined;
  readonly choose: (choice: SystemChoice) => void;
}

/** The last Book's choice, as the importer's settings keep it. */
export interface LastSystem {
  readonly get: () => SystemChoice | undefined;
  readonly set: (choice: SystemChoice) => void;
}

/** The Book's choice as its entry keeps it, offered from the default collection's system or the last Book's where it has none. */
export function storedSystem(books: Pick<BookStore, 'entry' | 'choose'>, pdf: DraftPdf, last: LastSystem): SystemMemory {
  const chosen = (): SystemChoice | undefined => books.entry(pdf.sha256)?.system;
  return {
    chosen,
    offered: (offer, library) => {
      const ofCollection = collectionSystem(library);
      const candidates = [chosen(), ofCollection === null ? undefined : { kind: 'system', systemId: ofCollection } as const, last.get()];
      return candidates.find((choice): choice is SystemChoice => choice !== undefined && offers(offer, choice));
    },
    choose: (choice) => {
      void books.choose(pdf, choice);
      last.set(choice);
    },
  };
}
