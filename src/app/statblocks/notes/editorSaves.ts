import type { App, Editor, MarkdownView, TAbstractFile, TFile } from 'obsidian';
import { holdsUnsavedText } from '../../utils/unsavedText';
import type { WriteResult } from './applyWrites';
import { loadedMarkdownViews } from './openEditors';
import type { NotePatch } from './patchTypes';

/** One write into an editor: its text before and after, and the patches it took. */
interface EditorStep {
  readonly before: string;
  readonly after: string;
  readonly patches: readonly NotePatch[];
}

interface EditedNote {
  readonly view: MarkdownView;
  readonly file: TFile;
  steps: EditorStep[];
  /** How many of `steps` the editor holds: the rest were undone there. */
  held: number;
  /** What the file held after the last patches: read from it, since Obsidian takes a text for saved before its save went through. Null once the file read otherwise. */
  saved: Promise<string | null>;
  /** The editor's text, whatever was typed around the patches. */
  text: string;
  failed: boolean;
  saving: Promise<void> | null;
}

/** What an editor held as it closed or moved on: its text over the file it was typed over, and the patches in it. */
export interface LostText {
  readonly saved: string | null;
  readonly text: string;
  /** Applied where the file reads otherwise by now; none where the editor's own save may have gone through. */
  readonly patches: readonly NotePatch[];
}

/** A view can close or move on to another note while its save is still in flight. */
export class EditorSaves {
  private readonly notes = new Set<EditedNote>();
  /** Atlas's own write is changing an editor: no typing and no undo, though it may give the text of an earlier step. */
  private writing = false;

  constructor(private readonly app: App, private readonly recover: (file: TFile, lost: LostText) => Promise<void>) {}

  /** Runs a write into an editor. */
  duringWrite(write: () => void): void {
    this.writing = true;
    try {
      write();
    } finally {
      this.writing = false;
    }
  }

  /** `before`: the editor's text before the write. */
  remember(view: MarkdownView, wasSaved: boolean, before: string, results: readonly WriteResult[]): void {
    if (!view.file) return;
    let note = [...this.notes].find((item) => item.view === view && item.file === view.file);
    if (!note) {
      note = { view, file: view.file, steps: [], held: 0, saved: Promise.resolve(null), text: '', failed: false, saving: null };
    } else if (wasSaved && !note.failed && !note.saving) {
      // Obsidian saved the preceding edits between two transactions of ours.
      note.held = 0;
    }
    // The one written to last comes last.
    this.notes.delete(note);
    this.notes.add(note);
    note.saved = this.app.vault.read(note.file).catch(() => null);
    note.text = view.editor.getValue();
    // Builders would take a new base on retry and could overwrite a later edit.
    note.steps = [...note.steps.slice(0, note.held), { before, after: note.text, patches: results.flatMap((result) => result.applied) }];
    note.held = note.steps.length;
  }

  /** Someone typed, or undid, in an editor: a note written to goes by what it holds now, which nobody can read once it is closed. */
  typed(editor: Editor): void {
    if (this.writing) return;
    for (const note of this.notes) {
      if (note.view.editor !== editor || note.view.file !== note.file) continue;
      const text = editor.getValue();
      note.text = text;
      note.held = heldAt(note, text);
    }
  }

  /**
   * The file was written, by Obsidian's save or anyone else. Once it holds the editor's text there is
   * nothing left to save. Once it reads otherwise than the text the editor was typed over, that text
   * stops counting, also where the file reads so again later: the editor's text would then go over a
   * later word. A write of the same bytes changes nothing.
   */
  modified(file: TAbstractFile): void {
    for (const note of this.notes) {
      if (note.file.path !== file.path) continue;
      note.saved = note.saved.then(async (base) => {
        const disk = await this.app.vault.read(note.file).catch(() => null);
        if (disk === note.text) this.notes.delete(note);
        return disk === base ? base : null;
      });
    }
  }

  /** A replacement at the same path must never receive the deleted note's edits. */
  deleted(file: TAbstractFile): void {
    for (const note of this.notes) if (note.file === file || note.file.path.startsWith(`${file.path}/`)) this.notes.delete(note);
  }

  hasUnsaved(): boolean {
    if (!this.notes.size) return false;
    const open = new Set(loadedMarkdownViews(this.app));
    return [...this.notes].some(({ view, file, failed, saving }) => failed || saving !== null || (open.has(view) && view.file === file && holdsUnsavedText(view)));
  }

  async flush(file?: string | TFile, requireSave = false): Promise<void> {
    const tabs = new Map<TFile, EditedNote[]>();
    for (const note of this.notes) {
      if (file === undefined || note.file === file || note.file.path === file) tabs.set(note.file, [note, ...tabs.get(note.file) ?? []]);
    }
    for (const result of await Promise.allSettled([...tabs.values()].map((notes) => this.flushTabs(notes)))) {
      if (result.status === 'fulfilled') continue;
      if (requireSave) throw result.reason;
      console.error('[Atlas] Saving a statblock note failed:', result.reason);
    }
  }

  /** The tabs of one note, the one written to last first: over its text that of an older one counts no more, also where the file reads as before. */
  private async flushTabs(notes: readonly EditedNote[]): Promise<void> {
    for (const [index, note] of notes.entries()) {
      await this.flushNote(note);
      for (const older of notes.slice(index + 1)) older.saved = Promise.resolve(null);
    }
  }

  private async flushNote(note: EditedNote): Promise<void> {
    while (this.notes.has(note)) {
      note.saving ??= this.save(note).finally(() => { note.saving = null; });
      await note.saving;
    }
  }

  private async save(note: EditedNote): Promise<void> {
    const { view, file, steps } = note;
    try {
      const current = this.app.vault.getFileByPath(file.path);
      if (current === file) {
        const isOpen = view.file === file && loadedMarkdownViews(this.app).includes(view);
        // A view just switched to Reading may hold a save of its own still; after a failure its buffer is no help there.
        if (isOpen && (!note.failed || view.getMode() === 'source')) {
          const { text } = note;
          await view.save();
          note.saved = Promise.resolve(text);
        // Obsidian saves as it closes, and tells nobody where that fails: the file does.
        } else {
          const saved = await note.saved;
          const patches = note.failed ? note.steps.slice(0, note.held).flatMap((step) => step.patches) : [];
          if (saved !== null || patches.length) await this.recover(current, { saved, text: note.text, patches });
        }
      }
    } catch (error) {
      if (this.notes.has(note) && this.app.vault.getFileByPath(file.path) === file) {
        note.failed = true;
        throw error;
      }
    }
    note.failed = false;
    const isLeft = (step: EditorStep): boolean => !steps.includes(step);
    note.held = note.steps.slice(0, note.held).filter(isLeft).length;
    note.steps = note.steps.filter(isLeft);
    if (!note.steps.length) this.notes.delete(note);
  }
}

/** How many steps an editor holds that reads `text`: undo and redo give it the very text it had around a step, the nearest one where several read alike. */
function heldAt({ steps, held }: EditedNote, text: string): number {
  let nearest: number | null = null;
  for (let count = 0; count <= steps.length; count++) {
    if (steps[count - 1]?.after !== text && steps[count]?.before !== text) continue;
    if (nearest === null || Math.abs(count - held) < Math.abs(nearest - held)) nearest = count;
  }
  return nearest ?? held;
}
