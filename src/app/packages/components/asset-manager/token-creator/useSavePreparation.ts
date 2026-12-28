import { useEffect, useRef } from 'react';
import type { App } from 'obsidian';
import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import { useRingDefaults } from '../../../../ringPanel/cardFrame';
import type { PreviewConversionKind } from './creatorDraft';
import type { PreparedSaveLookup } from './preparedSave';
import { CreatorSavePreparation } from './savePreparation';
import type { CreatorMode, TokenPreview } from './types';

/**
 * Keeps a `CreatorSavePreparation` synced with the token creator's previews while creating tokens.
 * Pauses while initial previews convert so cards appear without contention, and disposes everything on unmount.
 */
export function useSavePreparation(
  app: App | null,
  mode: CreatorMode,
  enabled: boolean,
  previews: readonly TokenPreview[],
  paused: boolean,
  optimizedOf: (id: string, kind: PreviewConversionKind) => Promise<ProcessedImage | undefined>,
  optimizedKindOf: (id: string) => PreviewConversionKind | undefined,
): PreparedSaveLookup | undefined {
  const defaults = useRingDefaults(app);
  const prepRef = useRef<CreatorSavePreparation | null>(null);
  const active = enabled && mode === 'token';
  if (active && !prepRef.current) {
    prepRef.current = new CreatorSavePreparation(app, optimizedOf, optimizedKindOf);
  }

  useEffect(() => {
    if (!active) {
      prepRef.current?.dispose();
      prepRef.current = null;
      return;
    }
    prepRef.current?.sync(previews, paused, defaults);
  }, [active, previews, paused, defaults]);

  useEffect(() => () => {
    prepRef.current?.dispose();
    prepRef.current = null;
  }, []);

  return active ? prepRef.current ?? undefined : undefined;
}
