import type { App, MarkdownView, TFile } from 'obsidian';
import { holdsUnsavedText } from '../../utils/unsavedText';
import type { WriteResult } from './applyWrites';
import { loadedMarkdownViews } from './openEditors';
import type { NotePatch } from './patchTypes';

interface EditedNote {
  readonly view: MarkdownView;
  readonly file: TFile;
  readonly patches: NotePatch[];
  failed: boolean;
  saving: Promise<void> | null;
}

/** A view can close or move on to another note while its save is still in flight. */
export class EditorSaves {
  private readonly notes = new Set<EditedNote>();

  constructor(private readonly app: App, private readonly recover: (file: TFile, patches: readonly NotePatch[]) => Promise<void>) {}

  remember(view: MarkdownView, wasSaved: boolean, results: readonly WriteResult[]): void {
    if (!view.file) return;
    let note = [...this.notes].find((item) => item.view === view && item.file === view.file);
    if (!note) {
      note = { view, file: view.file, patches: [], failed: false, saving: null };
      this.notes.add(note);
    } else if (wasSaved && !note.failed && !note.saving) {
      // Obsidian saved the preceding edits between two transactions of ours.
      note.patches.length = 0;
    }
    // Builders would take a new base on retry and could overwrite a later edit.
    for (const result of results) note.patches.push(...result.applied);
  }

  hasUnsaved(): boolean {
    if (!this.notes.size) return false;
    const open = new Set(loadedMarkdownViews(this.app));
    return [...this.notes].some(({ view, file, failed, saving }) => failed || saving !== null || (open.has(view) && view.file === file && holdsUnsavedText(view)));
  }

  async flush(path?: string, requireSave = false): Promise<void> {
    const notes = [...this.notes].filter((note) => path === undefined || note.file.path === path);
    for (const result of await Promise.allSettled(notes.map((note) => this.flushNote(note)))) {
      if (result.status === 'fulfilled') continue;
      if (requireSave) throw result.reason;
      console.error('[Atlas] Saving a statblock note failed:', result.reason);
    }
  }

  private async flushNote(note: EditedNote): Promise<void> {
    while (this.notes.has(note)) {
      note.saving ??= this.save(note).finally(() => { note.saving = null; });
      await note.saving;
    }
  }

  private async save(note: EditedNote): Promise<void> {
    const { view, file, patches } = note;
    const count = patches.length;
    try {
      const current = this.app.vault.getFileByPath(file.path);
      if (current) {
        const isOpen = view.file === file && loadedMarkdownViews(this.app).includes(view);
        // A view just switched to Reading may hold a save of its own still; after a failure its buffer is no help there.
        if (isOpen && (!note.failed || view.getMode() === 'source')) await view.save();
        // Obsidian normally saves on close. After a failure only the file can tell which patches still fit.
        else if (note.failed) await this.recover(current, patches.slice());
      }
    } catch (error) {
      if (this.app.vault.getFileByPath(file.path)) {
        note.failed = true;
        throw error;
      }
    }
    note.failed = false;
    patches.splice(0, count);
    if (!patches.length) this.notes.delete(note);
  }
}
