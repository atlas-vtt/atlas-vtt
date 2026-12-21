import { createContext, useContext, useEffect, useMemo, useReducer } from 'react';
import type { App } from 'obsidian';
import { characterOfNote } from '../../../characters/playerCharacters';
import type { RecoveryButton } from '../../../recovery/recoveryTypes';
import { AssetService, type TokenAsset } from '../../../services/AssetService';
import type { StatblockTemplate, TemplateId } from '../../model/templateTypes';
import { REFRESH_ASSETS } from '../../../services/assetEvents';

/** The recovery buttons the pane offers its note's player character. */
export interface PaneRecovery {
  /** The note the character's statblock is. */
  readonly notePath: string;
  /** The character: every player character linking the note is one, named by the first of them made (`characterOfNote`). */
  readonly character: TokenAsset;
  readonly templateId: TemplateId;
  /** The template the note is drawn with, whose fields the rest reads. */
  readonly template: StatblockTemplate;
  readonly buttons: readonly RecoveryButton[];
}

export const PaneRecoveryContext = createContext<PaneRecovery | null>(null);

/** The pane's recovery buttons; null where it offers none. */
export function usePaneRecoveryContext(): PaneRecovery | null {
  return useContext(PaneRecoveryContext);
}

/**
 * The recovery buttons beside a note (R4): only where the note is a player character's statblock,
 * and its template has buttons; none for values no note holds. Read again when the asset
 * index changes (a token made a player character or linked) and when the template changes.
 */
export function usePaneRecovery(app: App, notePath: string | undefined, template: StatblockTemplate): PaneRecovery | null {
  const [revision, refresh] = useReducer((count: number): number => count + 1, 0);

  // The vault check and every change of a token's record end in `refresh-assets`.
  useEffect(() => {
    const ref = app.workspace.on(REFRESH_ASSETS, refresh);
    return () => app.workspace.offref(ref);
  }, [app]);

  return useMemo((): PaneRecovery | null => {
    if (notePath === undefined) return null;
    const character = characterOfNote(AssetService.getInstance(app).loadedTokenAssets(), notePath);
    if (!character) return null;
    const buttons = template.recovery ?? [];
    return buttons.length > 0 ? { notePath, character, templateId: template.id, template, buttons } : null;
    // `revision` reads the index again after it changed.
  }, [app, notePath, template, revision]);
}
