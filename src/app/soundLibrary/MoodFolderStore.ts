import type { App, EventRef, TAbstractFile } from 'obsidian';
import { ATLAS_VTT_DIR } from '../services/assetPaths';
import { runInBackground } from '../utils/backgroundTask';
import {
  MOOD_FOLDERS_FILE,
  moodFoldersFileText,
  NO_FOLDER_LOOK,
  readMoodFolderLook,
  readMoodFolderLooks,
  type MoodFolderLook,
  type MoodFolderLooks,
} from './moodFolderMeta';

const NO_LOOKS: MoodFolderLooks = {};

/**
 * The GM's folder pictures and crests, once for the whole vault in `atlas-vtt/mood-folders.json`:
 * read when first asked for, kept current as the file changes on any device. One per app, released
 * when the plugin unloads.
 */
export class MoodFolderStore {
  private static readonly instances = new WeakMap<App, MoodFolderStore>();

  static forApp(app: App): MoodFolderStore {
    let store = MoodFolderStore.instances.get(app);
    if (!store) {
      store = new MoodFolderStore(app);
      MoodFolderStore.instances.set(app, store);
    }
    return store;
  }

  static release(app: App): void {
    MoodFolderStore.instances.get(app)?.destroy();
    MoodFolderStore.instances.delete(app);
  }

  private looks: MoodFolderLooks = NO_LOOKS;
  private loaded = false;
  private started = false;
  private loading: Promise<void> | null = null;
  private lastText = '';
  private writes: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<() => void>();
  private readonly refs: EventRef[] = [];

  private constructor(private readonly app: App) {
    this.refs.push(
      app.vault.on('create', (file) => this.external(file)),
      app.vault.on('modify', (file) => this.external(file)),
      app.vault.on('delete', (file) => this.external(file, true)),
    );
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    runInBackground(this.whenLoaded(), 'Reading the mood folders');
  }

  whenLoaded(): Promise<void> {
    this.started = true;
    return (this.loading ??= this.read());
  }

  isLoaded(): boolean {
    this.start();
    return this.loaded;
  }

  /** Every folder look, by `folderKey`; the same object while nothing changed. */
  all(): MoodFolderLooks {
    this.start();
    return this.looks;
  }

  lookOf(key: string): MoodFolderLook {
    return this.all()[key] ?? NO_FOLDER_LOOK;
  }

  /** Sets a folder's picture and crest; an empty look removes what the file held for it. */
  saveLook(key: string, look: MoodFolderLook): void {
    this.start();
    const cleaned = readMoodFolderLook(look);
    const next: Record<string, MoodFolderLook> = { ...this.looks };
    if (Object.keys(cleaned).length === 0) delete next[key];
    else next[key] = cleaned;
    this.looks = next;
    this.changed();
    const text = moodFoldersFileText(this.looks);
    this.lastText = text;
    this.enqueueWrite(text);
  }

  /** Settles once everything saved so far is on disk. */
  flush(): Promise<void> {
    return this.writes;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private async read(): Promise<void> {
    try {
      const { adapter } = this.app.vault;
      if (await adapter.exists(MOOD_FOLDERS_FILE)) {
        const text = await adapter.read(MOOD_FOLDERS_FILE);
        this.lastText = text;
        this.looks = readMoodFolderLooks(text);
      } else {
        this.looks = NO_LOOKS;
      }
    } catch (error) {
      console.error('[Atlas] Reading the mood folders failed:', error);
    }
    this.loaded = true;
    this.changed();
  }

  private external(file: TAbstractFile, deleted = false): void {
    if (file.path !== MOOD_FOLDERS_FILE) return;
    if (deleted) {
      this.lastText = '';
      this.looks = NO_LOOKS;
      this.changed();
      return;
    }
    void this.readExternal();
  }

  private async readExternal(): Promise<void> {
    try {
      const text = await this.app.vault.adapter.read(MOOD_FOLDERS_FILE);
      if (text === this.lastText) return;
      this.lastText = text;
      this.looks = readMoodFolderLooks(text);
      this.changed();
    } catch (error) {
      console.error('[Atlas] Reading the mood folders failed:', error);
    }
  }

  private enqueueWrite(text: string): void {
    this.writes = this.writes.then(async () => {
      if (!this.app.vault.getAbstractFileByPath(ATLAS_VTT_DIR)) await this.app.vault.createFolder(ATLAS_VTT_DIR);
      const file = this.app.vault.getFileByPath(MOOD_FOLDERS_FILE);
      if (file) await this.app.vault.process(file, () => text);
      else await this.app.vault.create(MOOD_FOLDERS_FILE, text);
    }).catch((error: unknown) => {
      console.error('[Atlas] Writing the mood folders failed:', error);
    });
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private destroy(): void {
    for (const ref of this.refs.splice(0)) this.app.vault.offref(ref);
    this.listeners.clear();
  }
}
