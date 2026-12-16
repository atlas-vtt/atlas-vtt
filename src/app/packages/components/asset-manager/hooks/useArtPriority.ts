import { useCallback, useEffect, useRef } from 'react';
import type { App } from 'obsidian';
import type { AssetService } from '../../../../services/AssetService';
import { AssetThumbnailService, type ThumbnailAsset } from '../../../../services/AssetThumbnailService';
import { runInBackground } from '../../../../utils/backgroundTask';

/**
 * Reports the cards on screen that still wait for their art, so their
 * thumbnails are made ahead of the rest of the library, and made again where a
 * card found its thumbnail's file gone. Cards report as they mount; the ids of
 * one render go to the service together, in card order.
 */
export function useArtPriority(app: App, assetService: AssetService | null): (assetId: string) => void {
  const waiting = useRef<string[]>([]);
  const disposed = useRef(false);
  useEffect(() => {
    disposed.current = false;
    return (): void => { disposed.current = true; };
  }, []);

  return useCallback((assetId: string): void => {
    if (!assetService) return;
    if (waiting.current.length === 0) {
      queueMicrotask(() => {
        const assetIds = waiting.current;
        waiting.current = [];
        if (!disposed.current) runInBackground(makeFirst(AssetThumbnailService.getInstance(app, assetService), assetService, assetIds), 'Making the art of cards on screen');
      });
    }
    waiting.current.push(assetId);
  }, [app, assetService]);
}

async function makeFirst(thumbnails: AssetThumbnailService, assetService: AssetService, assetIds: readonly string[]): Promise<void> {
  const records = await Promise.all(assetIds.map((id) => assetService.getAssetById(id)));
  thumbnails.ensureThumbnails(records.filter((record): record is ThumbnailAsset => record?.type === 'token' || record?.type === 'map'));
  thumbnails.prioritize(assetIds);
}
