import { t } from '../i18n';
import { Autosave, type AutosaveTarget } from '../store/autosave';
import { NO_TEACHING, type BookTeaching, type KeptTeaching, type UnreadFix } from './bookTeaching';

/**
 * What a Book was taught, in the plugin's files: read once, and written a moment after each change. A file that could
 * not be read stays as it is, and what is taught from then on is written beside it. Fixes this version cannot read are
 * written back in their places.
 */

export interface TeachingFiles extends AutosaveTarget<KeptTeaching> {
  read(sha256: string): Promise<KeptTeaching | null>;
  changedAt(sha256: string): Promise<number>;
  /** The file beside the book's own, where what is taught goes while the book's own file cannot be read. */
  besidePath(sha256: string): string;
  readBeside(sha256: string): Promise<KeptTeaching | null>;
  writeBeside(value: KeptTeaching): Promise<void>;
}

export class TeachingFile {
  private unread: readonly UnreadFix[] = [];
  /** The Book has a teaching file that could not be read: nothing taught is written over it, but beside it (`besidePath`). */
  private held = false;
  private readonly autosave: Autosave<KeptTeaching>;
  private readonly besideSave: Autosave<KeptTeaching>;

  /** `notify`: tells the user something in a notice. */
  constructor(private readonly files: TeachingFiles, private readonly sha256: string, private readonly notify: (message: string) => void, autosaveMs?: number) {
    this.autosave = new Autosave<KeptTeaching>(files, 'teaching', autosaveMs);
    this.besideSave = new Autosave<KeptTeaching>({ write: (kept) => files.writeBeside(kept), remove: (sha) => files.remove(sha) }, 'teaching', autosaveMs);
  }

  /** What the Book was taught before; nothing where it never was. */
  async read(): Promise<BookTeaching> {
    try {
      const kept = await this.files.read(this.sha256);
      if (kept) return this.kept(kept);
      if ((await this.files.changedAt(this.sha256)) > 0) return await this.hold('its file holds no teaching this version can read');
      return NO_TEACHING;
    } catch (error: unknown) {
      return this.hold(error);
    }
  }

  write(teaching: BookTeaching): void {
    (this.held ? this.besideSave : this.autosave).schedule({ sha256: this.sha256, teaching, unread: this.unread });
  }

  async flush(): Promise<void> {
    await Promise.all([this.autosave.flush(), this.besideSave.flush()]);
  }

  async remove(): Promise<void> {
    await Promise.all([this.autosave.remove(this.sha256), this.besideSave.remove(this.sha256)]);
  }

  private kept(kept: KeptTeaching): BookTeaching {
    this.unread = kept.unread ?? [];
    return kept.teaching;
  }

  /** The Book's teaching file could not be read: it stays as it is, and teaching goes on from what was taught beside it before, if anything was. */
  private async hold(why: unknown): Promise<BookTeaching> {
    this.held = true;
    console.error('[Atlas Books] The teaching could not be read; what is taught now is saved beside it', why);
    this.notify(t('teach.held', { file: this.files.besidePath(this.sha256) }));
    const beside = await this.files.readBeside(this.sha256).catch(() => null);
    return beside ? this.kept(beside) : NO_TEACHING;
  }
}
