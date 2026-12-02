import { normalizePath, type App } from 'obsidian';
import { FOG_PICTURE_SIDE } from '../../pixi/fog/FogArt';
import { decodeImage, imageMimeType } from '../../pixi/decodedImage';
import { imageMimeType as sentMimeType } from './assetServe.ts';
import type { FogPictureFile } from './fogPicture.ts';
import { readShownFile } from './image/atlasImageHost.ts';

/** The vault's picture at `path` as players may be sent it as the fog's; null for none, or one they cannot be sent. */
export async function readFogPicture(app: App, path: string): Promise<FogPictureFile | null> {
  const file = app.vault.getFileByPath(normalizePath(path));
  if (file === null) return null;
  const image = await readShownFile(app, file);
  if (image === null) return null;
  // A tile's world size is made of the size the GM's own view reads the picture at on a desktop (`FogArt`).
  const decoded = await decodeImage(await app.vault.readBinary(file), imageMimeType(file.extension), FOG_PICTURE_SIDE);
  const { width, height } = decoded;
  if (decoded instanceof ImageBitmap) decoded.close();
  return { image, width, height, ...(sentMimeType(file.path) !== null && { file: file.path }) };
}
