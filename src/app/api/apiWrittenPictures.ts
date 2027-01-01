import type { App } from 'obsidian';
import { storedArtExtension } from '../services/assetImageFiles';
import { AssetService } from '../services/AssetService';
import { writeLookPicture } from '../services/storedArt';
import { picturesOfLooks } from '../tokenLooks/lookPictures';
import { trashVaultItems } from '../utils/trashVaultItem';
import type { VellumKeeper } from '../ringPanel/vellum/vellumJob';

/**
 * The pictures of a look one call writes into Atlas's assets folder (whole art, vellums); `discard` trashes those no
 * library token names, for a call that failed after it: Atlas may unload, or a later step fail, once the token is saved
 * with one.
 */
export class WrittenPictures implements VellumKeeper {
  private readonly written: string[] = [];

  constructor(private readonly app: App) {}

  async write(name: string, bytes: ArrayBuffer): Promise<string> {
    const path = await writeLookPicture(this.app, name, bytes, storedArtExtension(bytes));
    this.written.push(path);
    return path;
  }

  async keep(name: string, picture: Blob): Promise<string> {
    return this.write(name, await picture.arrayBuffer());
  }

  async letGo(path: string): Promise<void> {
    const index = this.written.indexOf(path);
    if (index >= 0) await this.takeBack(this.written.splice(index, 1));
  }

  async discard(): Promise<void> {
    if (this.written.length === 0) return;
    const named = new Set(picturesOfLooks(AssetService.getInstance(this.app).loadedTokenAssets()));
    await this.takeBack(this.written.splice(0).filter((path) => !named.has(path)));
  }

  private async takeBack(paths: readonly string[]): Promise<void> {
    const files = paths.flatMap((path) => this.app.vault.getFileByPath(path) ?? []);
    await trashVaultItems(this.app, files, (file, error) => {
      if (error) console.error('[AtlasApi] Could not take back a picture of a failed call:', file.path, error);
    });
  }
}
