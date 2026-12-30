import { readStatblocks, type BookDraft, type Crop } from '../scanJob/book/bookDraft';
import type { Matches } from '../scanJob/book/existingMatches';
import type { ImportUndo } from '../scanJob/book/importUndo';
import type { UndoResult } from '../scanJob/noteWriter';
import { safeNoteName, withoutExtension } from '../scanJob/noteNames';
import { ofBookTemplate, type ReadStatblock } from '../scanJob/scanJobTypes';
import type { KindTemplates } from '../scanJob/kindTemplates';
import type { BookSchema } from '../ownSchema/bookSchemaRecord';
import type { FitTemplate, TemplateFit } from '../scanJob/templateFit';
import { IDLE_TEACHING, type TeachState } from '../teach/teachMachine';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import type { BookCorrection } from '../ownSchema/bookCorrection';
import type { CorrectionResult } from '../ownSchema/correctionResult';
import type { FixResult } from '../teach/fixResult';
import type { RecognitionState } from '../scanJob/recognition/bookRecognition';

/** Everything Extract mode shows: plain data in one store. */

/** How far the reading of the pages has come. */
export type ScanPhase =
  | { readonly kind: 'idle' }
  /** The reading is on page `page` (counted from 1) of `total`. */
  | { readonly kind: 'reading'; readonly page: number; readonly total: number }
  | { readonly kind: 'stopped'; readonly page: number; readonly total: number }
  | { readonly kind: 'read' }
  | { readonly kind: 'failed'; readonly message: string };

/** The screens of a scan job, in order. */
export type ScanStep = 'reading' | 'book' | 'saved';

export type SavingState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'saving'; readonly done: number; readonly total: number }
  /** The save found notes or tokens it would write again, and waits for the user's answer before it writes anything. */
  | { readonly kind: 'asking'; readonly matches: Matches }
  /** Nothing could be saved (the template could not be written, the folder made). */
  | { readonly kind: 'failed'; readonly message: string }
  /** Some files could not be written; saving again goes on from the rest. */
  | { readonly kind: 'partial'; readonly failed: readonly { readonly path: string; readonly reason: string }[] };

/** A box drawn on a page while it is read as a statblock. */
export interface BoxUnderWay extends Crop {
  readonly key: number;
}

/** Where teaching a Book with text stands, the fixes and corrections taught and what the last one did. */
export interface TeachView {
  readonly state: TeachState;
  readonly fixes: readonly FieldFix[];
  /** What the user said of words on the page of a Book read by its own print. */
  readonly corrections: readonly BookCorrection[];
  readonly result: FixResult | CorrectionResult | null;
}

/** A note an import was asked for: `merged`, what changed in the book was added to one that holds more than an import wrote; `kept`, nothing of it was, as the note holds other values there; else written whole. */
export interface SavedNote {
  readonly name: string;
  readonly path: string;
  /** Atlas's library holds a token linked to it. */
  readonly token: boolean;
  readonly how?: 'merged' | 'kept';
}

/** A ticked statblock an import wrote nothing of: its box holds no text (`empty`), or the user skipped it as the vault has it already. */
export interface LeftOut {
  readonly name: string | null;
  /** Zero-based page it stands on. */
  readonly page: number;
  readonly why: 'empty' | 'skipped';
}

/** What a finished import made or changed; what earlier imports made and it left as it was is not counted. */
export interface SaveSummary {
  readonly statblocks: number;
  /** The statblocks' notes, by name, in the order of the book. */
  readonly notes: readonly SavedNote[];
  readonly leftOut: readonly LeftOut[];
  /** Ticked statblocks left out as only those with art were imported. */
  readonly withoutArt: number;
  /** Ticked statblocks never imported, left out as only tokens were imported; none where absent. */
  readonly notYet?: number;
  /** Pictures of statblocks and tokens written beside the notes. */
  readonly pictures: number;
  readonly tokens: number;
  readonly folder: string;
  /**
   * The tokens that went into Atlas's library: of them `updated` changed where they lie (none where absent), `elsewhere`
   * made in other collections than the chosen one by a try of the import before (none where absent), and the rest made
   * in the chosen collection, named where Atlas says it.
   */
  readonly library: {
    readonly tokens: number;
    readonly collection: string | null;
    readonly updated?: number;
    readonly elsewhere?: readonly { readonly collection: string | null; readonly tokens: number }[];
  } | null;
  /** Tokens already imported and unchanged in this save, skipped; none where absent. */
  readonly unchanged?: number;
  /** Notes the user changed in the vault since they were written, into which only what the book changed was written. */
  readonly patched: number;
  /** Notes the user changed in the vault that hold values of theirs where the book asks others: theirs stayed. */
  readonly conflicts: number;
  /** Notes whose picture the user changed in the vault, which the book asks another of: they kept theirs. */
  readonly keptPictures: number;
}

/** What the last undo took back: files moved to the trash, put back or kept, and tokens taken out of Atlas's library. */
export interface BookUndo extends UndoResult {
  readonly tokens: number;
  /** Tokens the import changed, which stay as they are; none where absent. */
  readonly changed?: number;
  /** Files that could not be put back; none where absent. */
  readonly failed?: readonly string[];
}

/** The template a book's notes name; `made` while its file is still to be written. */
export interface BookTemplate {
  readonly template: FitTemplate;
  readonly made: boolean;
  /** It is made of the Book itself: a later import brings its file up to what the Book is read as by then. */
  readonly own?: true;
}

/** Which template the notes are created with. */
export type CreateMode =
  /** The chosen template as it is. */
  | 'with'
  /** A copy of the chosen template with a field for every key it lacks. */
  | 'extended'
  /** A new template made from the statblocks. */
  | 'new';

export interface ExtractionState {
  readonly step: ScanStep;
  readonly phase: ScanPhase;
  /** The statblocks read, in the order of the book; they grow while it is read. */
  readonly statblocks: readonly ReadStatblock[];
  /** Zero-based pages that could not be read. */
  readonly skippedPages: readonly number[];
  /** The vault's templates; `null` until they are read. */
  readonly templates: readonly FitTemplate[] | null;
  /** The templates the reading made of the Book itself, before its draft holds them; `null` for a Book read into the vault's. */
  readonly schema: BookSchema | null;
  /** How the templates hold the statblocks of the book's template, the best first. */
  readonly fits: readonly TemplateFit[];
  /** The template the draft is made with, as chosen for the book; `null` for one made from the book. */
  readonly templateId: string | null;
  /** The folder the notes go to. */
  readonly folder: string;
  /** The book under review; `null` until it is read. */
  readonly draft: BookDraft | null;
  /** The template the draft's notes name, as the book shows its fields; `null` until the templates are read. */
  readonly template: BookTemplate | null;
  /** The templates the notes of the book's other kinds name, worked out with `template`. */
  readonly kindTemplates: KindTemplates;
  /** Boxes drawn on the pages that are still being read. */
  readonly adding: readonly BoxUnderWay[];
  readonly saving: SavingState;
  readonly summary: SaveSummary | null;
  /** What the last undo removed and kept. */
  readonly undone: BookUndo | null;
  /**
   * What the last Import did, which Undo import takes back; `null` before one and once it is taken back. It holds the
   * files as they were before the Import, so it stays in memory with the book's job while the importer runs, whatever
   * its panel does, and is not kept over a restart.
   */
  readonly lastImport: ImportUndo | null;
  readonly teach: TeachView;
  /** How far our recogniser got with a scanned Book's pages, which teaching it reads. */
  readonly recognition: RecognitionState;
  /** The zero-based pages of a Book with text that are pictures, whose words our recogniser read. */
  readonly pictured: readonly number[];
}

/** The statblocks the book's template holds: the draft's as read, or the reading's before there is one. */
export function bookStatblocks(state: Pick<ExtractionState, 'draft' | 'statblocks'>): ReadStatblock[] {
  return ofBookTemplate(state.draft ? readStatblocks(state.draft) : state.statblocks);
}

export function initialExtractionState(fileName: string, fallbackFolder: string): ExtractionState {
  return {
    step: 'reading',
    phase: { kind: 'idle' },
    statblocks: [],
    skippedPages: [],
    templates: null,
    schema: null,
    fits: [],
    templateId: null,
    folder: safeNoteName(withoutExtension(fileName), fallbackFolder),
    draft: null,
    template: null,
    kindTemplates: {},
    adding: [],
    saving: { kind: 'idle' },
    summary: null,
    undone: null,
    lastImport: null,
    teach: { state: IDLE_TEACHING, fixes: [], corrections: [], result: null },
    recognition: { kind: 'idle' },
    pictured: [],
  };
}
