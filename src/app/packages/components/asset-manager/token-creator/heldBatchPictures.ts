import type { App } from 'obsidian';
import { backgroundPicture, takeBack } from '../../../../ringPanel/backgroundPicture';
import { HeldPictureStore } from '../../../../ringPanel/heldPictures';
import type { ArtBatch } from '../../../../services/storedArt';
import type { TokenLook } from '../../../../tokenLooks/lookTypes';

/**
 * Tracks pictures the ring panel held while previews in a batch write side by side: stored once per held file,
 * and taken back only if every preview naming it fails or aborts before registration.
 */
export class HeldBatchPictures<R> {
  private store: HeldPictureStore;
  private readonly usersByPath = new Map<string, Set<string>>();
  private readonly pathsByPreview = new Map<string, Set<string>>();
  /** The last look resolved or given up: one at a time, so a picture that failed for one preview is stored again for the next. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly app: App, private readonly batch: ArtBatch<R>) {
    this.store = this.makeStore();
  }

  private makeStore(): HeldPictureStore {
    return new HeldPictureStore(async (file) => (await this.batch.write({ ...await backgroundPicture(file), forLook: true })).imagePath);
  }

  reset(): void {
    this.store = this.makeStore();
    this.usersByPath.clear();
    this.pathsByPreview.clear();
  }

  resolve(previewId: string, look: TokenLook | undefined): Promise<TokenLook | undefined> {
    return this.inTurn(() => this.storeFor(previewId, look));
  }

  release(previewId: string): Promise<void> {
    return this.inTurn(() => this.giveUp(previewId));
  }

  private inTurn<T>(task: () => Promise<T>): Promise<T> {
    const run = this.last.then(task, task);
    this.last = run.catch(() => undefined);
    return run;
  }

  private async storeFor(previewId: string, look: TokenLook | undefined): Promise<TokenLook | undefined> {
    const resolved = await this.store.look(look);
    const background = resolved?.background;
    const before = look?.background && 'picture' in look.background ? look.background.picture : undefined;
    if (background && 'picture' in background && background.picture !== before) {
      const path = background.picture;
      let users = this.usersByPath.get(path);
      if (!users) this.usersByPath.set(path, users = new Set());
      users.add(previewId);
      let used = this.pathsByPreview.get(previewId);
      if (!used) this.pathsByPreview.set(previewId, used = new Set());
      used.add(path);
    }
    return resolved;
  }

  private async giveUp(previewId: string): Promise<void> {
    const used = this.pathsByPreview.get(previewId);
    if (!used) return;
    this.pathsByPreview.delete(previewId);
    const orphaned: string[] = [];
    for (const path of used) {
      const users = this.usersByPath.get(path);
      users?.delete(previewId);
      if (!users || users.size === 0) {
        this.usersByPath.delete(path);
        orphaned.push(path);
      }
    }
    if (orphaned.length === 0) return;
    await takeBack(this.app, orphaned);
    this.batch.release(orphaned);
    // Reset so a later preview naming the same held file stores it again.
    this.store = this.makeStore();
  }
}
