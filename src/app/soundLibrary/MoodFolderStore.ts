import type { App } from 'obsidian';
import { ATLAS_VTT_DIR } from '../services/assetPaths';
import { RecordFiles, type RecordLayout, type StoredRecord } from '../services/recordFiles/RecordFiles';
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
const FOLDERS_ID = 'folders';

interface StoredMoodFolders extends StoredRecord {
  readonly folders: MoodFolderLooks;
}

function withLook(folders: MoodFolderLooks, key: string, look: MoodFolderLook): MoodFolderLooks {
  const next: Record<string, MoodFolderLook> = { ...folders };
  if (Object.keys(look).length === 0) delete next[key];
  else next[key] = look;
  return next;
}

const MOOD_FOLDER_LAYOUT: RecordLayout<StoredMoodFolders> = {
  root: ATLAS_VTT_DIR,
  kind: 'mood folder look',
  isRecordPath: (path) => path === MOOD_FOLDERS_FILE,
  // Even a broken file answers a record, so its next save replaces it rather than being refused.
  read: (text) => ({ id: FOLDERS_ID, folders: readMoodFolderLooks(text) }),
  text: (record) => moodFoldersFileText(record.folders),
  namedPath: (path) => path,
  recordPathIn: (path) => path,
  freeNamedPath: () => MOOD_FOLDERS_FILE,
  isNamedAfter: () => true,
};

class MoodFolderFiles extends RecordFiles<StoredMoodFolders> {
  constructor(app: App) {
    super(app, MOOD_FOLDER_LAYOUT);
  }
}

/**
 * The GM's folder pictures and crests, once for the whole vault in `atlas-vtt/mood-folders.json`:
 * kept current as the file changes on any device. One per app, released when the plugin unloads.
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

  private readonly files: MoodFolderFiles;
  private entries: readonly StoredMoodFolders[] | null = null;
  private looks: MoodFolderLooks = NO_LOOKS;
  private started = false;
  private queued: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  private constructor(app: App) {
    this.files = new MoodFolderFiles(app);
    this.files.onChange(() => this.changed());
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    runInBackground(this.files.load(), 'Reading the mood folders');
  }

  whenLoaded(): Promise<void> {
    this.started = true;
    return this.files.load();
  }

  isLoaded(): boolean {
    this.start();
    return this.files.isLoaded();
  }

  /** Every folder look, by `folderKey`; the same object while nothing changed. */
  all(): MoodFolderLooks {
    this.start();
    const entries = this.files.entries();
    if (entries !== this.entries) {
      this.entries = entries;
      this.looks = entries[0]?.folders ?? NO_LOOKS;
    }
    return this.looks;
  }

  lookOf(key: string): MoodFolderLook {
    return this.all()[key] ?? NO_FOLDER_LOOK;
  }

  /** Sets a folder's picture and crest; an empty look removes what the file held for it. */
  saveLook(key: string, look: MoodFolderLook): void {
    this.start();
    const cleaned = readMoodFolderLook(look);
    this.queued = this.queued.then(async () => {
      await this.files.load();
      const change = (stored: StoredMoodFolders): StoredMoodFolders => ({
        ...stored,
        folders: withLook(stored.folders, key, cleaned),
      });
      const entry = this.files.entries()[0];
      if (entry) this.files.update(FOLDERS_ID, change);
      else this.files.create(change({ id: FOLDERS_ID, folders: NO_LOOKS }), FOLDERS_ID);
    }).catch((error: unknown) => {
      console.error('[Atlas] Writing the mood folders failed:', error);
    });
  }

  /** Settles once everything saved so far is on disk. */
  flush(): Promise<void> {
    return this.queued.then(() => this.files.flush());
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private destroy(): void {
    this.files.destroy();
    this.listeners.clear();
  }
}
