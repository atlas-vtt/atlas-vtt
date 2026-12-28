import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import type { CardVellumChoice } from '../../../../ringPanel/vellum/cardVellum';
import type { ShownRing } from '../../../../tokenLooks/shownLook';
import type { PreviewConversionKind } from './creatorDraft';
import { isUntouchedCrop } from './prepareSaveImages';
import type { TokenPreview } from './types';

const fileIds = new WeakMap<File, number>();
let nextFileId = 1;

function fileIdOf(file: File): number {
  let id = fileIds.get(file);
  if (id === undefined) fileIds.set(file, id = nextFileId++);
  return id;
}

function ringKey(ring: ShownRing | null): string {
  return ring ? JSON.stringify([ring.id, ring.builtIn, ring.opening, ring.span, ring.aspect, ring.shape, ring.background ?? null]) : 'none';
}

export function cropSaveKey(file: File, preview: TokenPreview, framed: boolean, cutPaper: boolean): string {
  return `${fileIdOf(file)}|${framed ? 1 : 0}|${preview.imageScale}|${preview.imagePosition.x}|${preview.imagePosition.y}|${cutPaper ? 1 : 0}`;
}

export function wholeSaveKey(file: File, cutPaper: boolean): string {
  return `${fileIdOf(file)}|${cutPaper ? 1 : 0}`;
}

export function vellumSaveKey(file: File, preview: TokenPreview, framed: boolean, cutPaper: boolean, choice: CardVellumChoice | null, ring: ShownRing | null): string | null {
  if (!choice) return null;
  return `${fileIdOf(file)}|${preview.name}|${framed ? 1 : 0}|${preview.imageScale}|${preview.imagePosition.x}|${preview.imagePosition.y}|${cutPaper ? 1 : 0}|${String(choice.vellum)}|${choice.auto ? 1 : 0}|${ringKey(ring)}`;
}

export function cardPrepSignature(file: File, preview: TokenPreview, framed: boolean, choice: CardVellumChoice | null, ring: ShownRing | null, cutPaper: boolean | null): string {
  return `${fileIdOf(file)}|${framed ? 1 : 0}|${preview.name}|${preview.imageScale}|${preview.imagePosition.x}|${preview.imagePosition.y}|${choice ? `${String(choice.vellum)}:${choice.auto ? 1 : 0}` : 'none'}|${ringKey(ring)}|${String(cutPaper)}`;
}

export function needsCustomCrop(preview: TokenPreview, framed: boolean, cutPaper: boolean, optimizedKind: PreviewConversionKind | undefined): boolean {
  if (cutPaper) return true;
  const untouched = isUntouchedCrop(preview, framed);
  if (framed) return !untouched || optimizedKind !== 'default-crop';
  return !untouched || optimizedKind !== 'whole';
}

export interface PreparedCropBytes {
  readonly processed: ProcessedImage;
  readonly imageBytes: ArrayBuffer;
  readonly thumbnailBytes: ArrayBuffer | null;
}

export async function bufferProcessed(processed: ProcessedImage): Promise<PreparedCropBytes> {
  const [imageBytes, thumbnailBytes] = await Promise.all([
    processed.image.arrayBuffer(),
    processed.thumbnail ? processed.thumbnail.arrayBuffer() : Promise.resolve(null),
  ]);
  return { processed, imageBytes, thumbnailBytes };
}

export function processedBytes(result: ProcessedImage): number {
  return result.image.size + (result.thumbnail?.size ?? 0) + (result.preview?.size ?? 0) + (result.sourcePreview?.size ?? 0);
}
