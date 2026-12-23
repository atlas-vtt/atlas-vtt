import { sheetBase, type BookAbilityMessage, type BookFieldMessage, type BookListMessage, type BookStatblock, type SheetRaw, type WriteOutcome } from '../../protocol/index.ts';
import { fieldByKey } from '../../../statblocks/model/fieldKeys';
import type { ResolvedStatblock } from '../../../statblocks/model/resolvedTypes';
import { withHeaderFields } from '../../../statblocks/model/templateHeader';
import type { NotePatch } from '../../../statblocks/notes/patchTypes';
import { keyedEntryItems } from '../../../statblocks/values/entryKeys';
import { checkAbilityEdit } from './abilityEdit.ts';
import type { PlayedCharacter } from './characters.ts';
import { checkFieldEdit, checkMaxFieldEdit } from './fieldEdit.ts';
import { checkListEdit } from './listEdit.ts';
import type { LinkSource } from './NoteLinks.ts';
import { sheetLinks } from './sheetLinks.ts';
import type { CheckedEdit, EditInputs } from './statblockChecks.ts';
import type { StatblockWriteOutcome } from './statblockGate.ts';
import type { DrawnStatblock } from './statblockSheet.ts';
import { NO_STATBLOCK, StatblockSheets } from './statblockSheets.ts';
import type { AssetStoring } from '../assets/assetUses.ts';
import { t } from '../../../i18n';

export interface StatblockSharePorts {
  read(path: string): Promise<ResolvedStatblock | null>;
  write(path: string, patches: readonly NotePatch[]): Promise<StatblockWriteOutcome>;
  now(): number;
  /** The width of the GM's statblock panel, which the players' cards are laid out at; unset, a default. */
  panelWidth?(): number | undefined;
  /** How players are handed the whole texts a statblock names. */
  readonly stored?: AssetStoring | undefined;
  /** The text a link in an ability's name of a note names. */
  readLink?(path: string, link: string): Promise<string | null>;
  /** The note at `path` was read or its statblock drawn anew, or an edit of it is under way: the books of its characters are looked at again. */
  changed(path: string): void;
  /**
   * A player's edit was taken: they are sent their statblock again, whether or not it reads
   * otherwise, unless `asSent` (their page shows what they were sent: the edit set a value to what
   * it was), when only a statblock that reads otherwise goes.
   */
  answered(player: string, asSent: boolean): void;
  /** A character's note is sent its player read-only, because its template is missing: once per note. */
  readOnly?(path: string): void;
  /** What a player was sent of their statblock is another now: the links in it are (`links`). */
  sentAnew?(): void;
}

/** What the GM is told when a character's note goes to its player read-only: the note by its name, and that its template is missing. */
export function readOnlySheetText(path: string): string {
  const note = (path.split('/').pop() ?? path).replace(/\.md$/i, '');
  return t('online.sheet.templateMissing', { note });
}

/** A player's edit of their character's statblock: a value, an entry of a list, or an ability. */
type StatblockEditMessage = BookFieldMessage | BookAbilityMessage | BookListMessage;
export const isStatblockEdit = (message: { readonly t: string }): message is StatblockEditMessage => message.t === 'book-field' || message.t === 'book-ability' || message.t === 'book-list';

/** A player's edit checked by the check for its kind. */
function checkedEdit(inputs: EditInputs, message: StatblockEditMessage): CheckedEdit | null {
  switch (message.t) {
    case 'book-field': return checkFieldEdit(inputs, message);
    case 'book-list': return checkListEdit(inputs, message);
    case 'book-ability': return checkAbilityEdit(inputs, message);
  }
}

/**
 * The players' own characters' statblocks: each character's note drawn as its player is sent it,
 * the whole texts it names stored for that player alone, and the player's edits of its values,
 * lists and abilities checked against what they were last sent and what the note holds now, then
 * written into the note through Atlas's note writer. A statblock edit is never a step of the map's
 * undo history: it is the note's.
 */
export class StatblockShare {
  private readonly sheets: StatblockSheets;
  /** What each player was last sent of their statblock, and the note it was drawn of. */
  private readonly sentTo = new Map<string, { readonly path: string | null; readonly drawn: DrawnStatblock }>();
  /** The notes the GM was told are sent read-only. */
  private readonly toldReadOnly = new Set<string>();

  constructor(private readonly ports: StatblockSharePorts) {
    this.sheets = new StatblockSheets(ports);
  }

  /** The statblock a character's player gets now: none without a note, undefined while its note is read or drawn. */
  of(character: PlayedCharacter | null): DrawnStatblock | undefined {
    if (character === null || character.statblockPath === null) return NO_STATBLOCK;
    const drawn = this.sheets.drawn(character.statblockPath, character.key, character.drawnWith.definitions, character.drawnWith.resources);
    if (drawn?.statblock) this.tellReadOnly(character.statblockPath, drawn.statblock);
    return drawn;
  }

  /** A character's note as it is drawn now; undefined before it was read. */
  resolved(path: string): ResolvedStatblock | null | undefined {
    return this.sheets.resolved(path);
  }

  /** What a player was sent of their character's statblock: null when a book went without one. */
  sent(player: string, character: PlayedCharacter | null, drawn: DrawnStatblock | null): void {
    if (drawn === null) this.sentTo.delete(player);
    else this.sentTo.set(player, { path: character?.statblockPath ?? null, drawn });
    this.ports.sentAnew?.();
  }

  /** What a player was last sent of their statblock; null for none. */
  sentOf(player: string): DrawnStatblock | null {
    return this.sentTo.get(player)?.drawn ?? null;
  }

  /** The links in what a player was last sent of their statblock (`sheetLinks`), with the note they stand in. */
  linksOf(player: string): LinkSource[] {
    const sent = this.sentTo.get(player);
    return sent?.path == null ? [] : [{ source: sent.path, targets: sheetLinks(sent.drawn) }];
  }

  /** The player left: what they were sent no longer counts. */
  left(player: string): void {
    this.sentTo.delete(player);
  }

  /** A note may read otherwise (every note for null): it is read again. */
  changed(path: string | null): void {
    this.sheets.forget(path);
  }

  /** Only the notes of characters still played are kept. */
  retain(paths: ReadonlySet<string>): void {
    this.sheets.retain(paths);
    for (const path of [...this.toldReadOnly]) if (!paths.has(path)) this.toldReadOnly.delete(path);
  }

  /**
   * Tells the GM once that a note goes to its player read-only because its template is missing: the
   * page can only say that nothing may be changed, and the GM is the one who can mend the template.
   * A note that becomes changeable again is told of anew.
   */
  private tellReadOnly(path: string, statblock: BookStatblock): void {
    if (statblock.editable || this.sheets.resolved(path)?.templateStatus !== 'missing') {
      this.toldReadOnly.delete(path);
      return;
    }
    if (this.toldReadOnly.has(path)) return;
    this.toldReadOnly.add(path);
    this.ports.readOnly?.(path);
  }

  /** Whether an edit of a character can be held against what its player was shown: its note is read as it stands, nothing is being written into it, and they were sent its statblock; or it has none. */
  isShown(player: string, { statblockPath: path }: PlayedCharacter): boolean {
    return path === null || (this.sheets.checkable(path) && !this.sheets.isWriting(path) && this.sentTo.get(player)?.path === path);
  }

  /** What a character's note holds now of the value or the list an edit is about, by the names their page knows it by (`writeBase`); null for nothing. */
  held({ statblockPath: path }: PlayedCharacter, message: StatblockEditMessage): SheetRaw {
    const template = path === null ? null : this.sheets.resolved(path)?.template;
    const field = template ? fieldByKey(withHeaderFields(template).fields, message.t === 'book-ability' ? message.list : message.key) : undefined;
    const read = path === null || field === undefined ? undefined : this.sheets.read(path, field);
    if (read === undefined) return null;
    return message.t === 'book-ability' ? keyedEntryItems(read.value).map(({ key }) => key) : sheetBase(read.value);
  }

  /** A player's edit of their own character's statblock; `done` hears what became of it, before the statblock that holds it goes. */
  write(from: string, character: PlayedCharacter, message: StatblockEditMessage, done: (outcome: WriteOutcome) => void): void {
    const inputs = this.inputsFor(from, character);
    const checked = inputs === null ? null : checkedEdit(inputs, message);
    if (inputs === null || checked === null || character.statblockPath === null) return done('refused');
    const asSent = inputs.sent !== null && inputs.sent !== undefined && showsAsSent(inputs.sent, message);
    this.commit(character.statblockPath, checked, (outcome) => {
      done(outcome);
      if (outcome === 'taken') this.ports.answered(from, asSent);
    });
  }

  /**
   * A maximum a player set of their character's resource that their note's number field `key` gives
   * (`checkMaxFieldEdit`); `done` hears what became of it, at once where the note holds that number already.
   */
  writeMax(from: string, character: PlayedCharacter, key: string, max: number, done: (outcome: WriteOutcome) => void): void {
    const inputs = this.inputsFor(from, character);
    const checked = inputs === null ? null : checkMaxFieldEdit(inputs, key, max);
    if (checked === null || character.statblockPath === null) return done('refused');
    this.commit(character.statblockPath, checked, done);
  }

  /** What a player's edit of their character's note is checked against; null while the note may have changed (a template restricting a field) and is read again first. */
  private inputsFor(from: string, character: PlayedCharacter): EditInputs | null {
    const path = character.statblockPath;
    if (path === null || !this.sheets.checkable(path)) return null;
    const sent = this.sentTo.get(from);
    // What the player was sent counts only while it is of this note (the GM may have linked another since).
    return { resolved: this.sheets.resolved(path), sent: sent?.path === path ? sent.drawn.statblock : null, read: (field) => this.sheets.read(path, field) };
  }

  /** Writes a checked edit into the note, held as written until it is read back; `done` hears what became of it. */
  private commit(path: string, checked: CheckedEdit, done: (outcome: WriteOutcome) => void): void {
    if (checked.patches.length === 0) return done('taken');
    this.sheets.hold(path, checked.written);
    const notWritten = (outcome: WriteOutcome): void => {
      this.sheets.drop(path);
      done(outcome);
    };
    void this.ports.write(path, checked.patches).then((outcome) => {
      if (outcome.problem !== null) return notWritten('refused');
      // The GM changed the very thing while it was being written.
      if (outcome.conflicts.length > 0) return notWritten('both');
      this.sheets.settle(path, checked.written);
      done('taken');
    }, () => notWritten('refused'));
    this.ports.changed(path);
  }
}

/**
 * Whether a page that made this edit shows what it was sent: a value set, not a cell of a table, to
 * what every place of it in the statblock holds already. The page shows each edit at once, so for
 * any other edit what it shows is the GM's to confirm or correct.
 */
function showsAsSent(sent: BookStatblock, message: StatblockEditMessage): boolean {
  if (message.t !== 'book-field' || message.cell !== undefined) return false;
  const values = fieldValues(sent, message.key);
  const asked = JSON.stringify(message.value);
  return values.length > 0 && values.every((value) => JSON.stringify(value) === asked);
}

/** The values a statblock offers its player to change under `key`, wherever it shows them. */
function fieldValues(node: unknown, key: string): unknown[] {
  if (Array.isArray(node)) return node.flatMap((child) => fieldValues(child, key));
  if (node === null || typeof node !== 'object') return [];
  const record = node as Record<string, unknown>;
  const own = record.key === key && typeof record.base === 'string' && typeof record.type === 'string' ? [record.value] : [];
  return [...own, ...Object.values(record).flatMap((child) => fieldValues(child, key))];
}
