import type { App } from 'obsidian';
import { storedArtExtension } from '../services/assetImageFiles';
import { writeLookPicture } from '../services/storedArt';
import { trashVaultItems } from '../utils/trashVaultItem';
import { isAnimatedImageFile } from '../imageProcessing/animatedImages';
import { videoPosterBlob } from '../pixi/mosaicCanvas/video/videoPoster';
import { ringDefaultsOf } from '../ringPanel/cardFrame';
import type { ArtSource } from '../ringPanel/vellum/artReadings';
import { liveAsk, vellumAsked } from '../ringPanel/vellum/liveVellum';
import { makeVellum, type MadeVellum, type VellumKeeper } from '../ringPanel/vellum/vellumJob';
import type { TokenLook } from '../tokenLooks/lookTypes';
import { resolveShownLook } from '../tokenLooks/resolveLook';
import type { Running } from './apiRunning';

/** A library token a plugin makes or changes, as its vellum is made for it. */
export interface ApiVellumToken {
  readonly name: string;
  /** Its look and ring switch before the call; none for a token the call makes. */
  readonly before: { readonly look: TokenLook | undefined; readonly showRing: boolean } | null;
  readonly look: TokenLook | undefined;
  readonly showRing: boolean;
  /** The token's cropped picture: its bytes for one being made, else its vault path. */
  readonly picture: Blob | string;
  /** The call gave it a new picture. */
  readonly artChanged: boolean;
}

const WEBM = [0x1a, 0x45, 0xdf, 0xa3];

/** A picture not in the vault yet as vellum reads it: a video's first frame stands for it, and art that moves casts no shadow. */
function bytesArtSource(picture: Blob): ArtSource {
  return {
    key: 'bytes',
    load: async () => {
      const head = new Uint8Array(await picture.slice(0, 4).arrayBuffer());
      if (WEBM.every((byte, index) => head[index] === byte)) return { still: await videoPosterBlob(await picture.arrayBuffer(), 'video/webm'), moving: true };
      return { still: picture, moving: await isAnimatedImageFile(picture) };
    },
  };
}

const withoutBackground = (look: TokenLook | undefined): TokenLook | undefined => {
  if (!look || !('background' in look)) return look;
  const { background: _made, ...rest } = look;
  return Object.keys(rest).length > 0 ? rest : undefined;
};

/**
 * The look a plugin's call stores for `token`, with the vellum it brings made from the token's art and kept by `keeper`:
 * the one it had, made anew where the call gave it new art or a ring of another opening, as automatic as it was; and for
 * a token the call makes, the vellum that comes by itself with a ring on see-through art. Nothing is kept where Atlas
 * unloads meanwhile.
 */
export async function apiLookWithVellum(app: App, token: ApiVellumToken, keeper: VellumKeeper, running: Running): Promise<TokenLook | undefined> {
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const after = resolveShownLook({ look: token.look, showRing: token.showRing }, null, defaultRing, ringOf);
  const before = resolveShownLook(token.before ?? { look: { ring: null }, showRing: false }, null, defaultRing, ringOf);
  const artPath = after.art.picture?.kind === 'vault' ? after.art.picture.path : typeof token.picture === 'string' ? token.picture : null;
  const asked = vellumAsked({ name: token.name, artPath: artPath ?? '', before, after, background: token.look?.background, artChanged: token.artChanged }, token.before === null);
  if (!asked) return token.look;
  const ask = artPath !== null
    ? liveAsk(app, { name: token.name, artPath, before, after, background: token.look?.background }, asked)
    : { seed: token.name, art: bytesArtSource(token.picture as Blob), shown: after, ...asked };
  const made: MadeVellum[] = [];
  await makeVellum(ask, keeper, { wanted: running, take: (vellum) => { if (vellum) made.push(vellum); } });
  const rest = withoutBackground(token.look);
  return made[0] ? { ...rest, background: made[0].background } : rest;
}

/** The vellums one call writes into Atlas's assets folder; `discard` trashes them, for a call that failed after it. */
export class WrittenVellums implements VellumKeeper {
  private readonly written: string[] = [];

  constructor(private readonly app: App) {}

  async keep(name: string, picture: Blob): Promise<string> {
    const bytes = await picture.arrayBuffer();
    const path = await writeLookPicture(this.app, name, bytes, storedArtExtension(bytes));
    this.written.push(path);
    return path;
  }

  async letGo(path: string): Promise<void> {
    const index = this.written.indexOf(path);
    if (index >= 0) await this.takeBack(this.written.splice(index, 1));
  }

  async discard(): Promise<void> {
    await this.takeBack(this.written.splice(0));
  }

  private async takeBack(paths: readonly string[]): Promise<void> {
    const files = paths.flatMap((path) => this.app.vault.getFileByPath(path) ?? []);
    await trashVaultItems(this.app, files, (file, error) => {
      if (error) console.error('[AtlasApi] Could not take back a picture of a failed call:', file.path, error);
    });
  }
}
