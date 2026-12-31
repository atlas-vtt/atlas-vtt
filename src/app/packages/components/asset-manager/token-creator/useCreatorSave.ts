import { useCallback, useState } from 'react';
import type { App } from 'obsidian';
import { AssetRegistrationUncertainError } from '../../../../services/assetRegistrationRecovery';
import type { AssetService } from '../../../../services/AssetService';
import type { FrameProgress } from '../../primitives/frameProgress';
import { useProgressSource } from '../../primitives/useFrameProgress';
import { saveTokenPreviews } from './saveTokenPreviews';
import { hasUnsettledPreviews, keepCreatorSave } from './creatorDraft';
import { useSettledDraft } from './useSettledDraft';
import type { SavedToken } from './tokenStatblocks';
import type { useTokenPreviews } from './useTokenPreviews';
import type { useStatblockRow } from './useStatblockRow';
import { useDoubtedCards } from './useDoubtedCards';
import type { CreatorMode, EditTokenInput, HandedCards } from './types';
import { t } from '../../../../i18n';
import { REFRESH_ASSETS } from '../../../../services/assetEvents';

interface CreatorSaveOptions {
  app: App | null;
  assetService: AssetService | null;
  /** The asset service could not start. */
  libraryFailed: boolean;
  mode: CreatorMode;
  collection: string;
  /** Edited assets stay each in the collection it is in: no other was chosen. */
  staysInCollection: boolean;
  /** The assets edited; null while creating. */
  editTokens: readonly EditTokenInput[] | null;
  /** The previews are the draft a closed creator left, and are one again when this creator closes. */
  keepsDraft: boolean;
  /** The previews are cards a plugin handed over. */
  handed: HandedCards | null;
  playerCharacters: boolean;
  previews: ReturnType<typeof useTokenPreviews>;
  statblockRow: ReturnType<typeof useStatblockRow>;
  signal: AbortSignal;
  /** Whether saving may start now (another pane open, a tag being made, no index yet). */
  allowed: boolean;
  /** A save stored at least one asset, whether or not it stored all. */
  onStored?: (() => void) | undefined;
  onSaved: () => void;
}

export interface CreatorSave {
  isSubmitting: boolean;
  saveError: string;
  /** The last save stored fewer previews than it was given, so its step did not finish. */
  saveFailed: boolean;
  /** Previews whose registration is in doubt: saving again could register them twice. */
  saveBlocked: boolean;
  /** Which previews of the draft it opened with are still to be saved is not known yet: a save before may store some. */
  settling: boolean;
  /** Saving's progress, for the footer alone to read: the creator's cards and rings do not render at its steps. */
  progress: FrameProgress;
  submit: () => Promise<void>;
  /** Forgets the state of an earlier save, as a creator opening again does; previews in doubt stay so. */
  clear: () => void;
  /** Previews the GM removed, which no longer hold saving back. */
  forget: (ids: readonly string[]) => void;
}

/** Saving the creator's previews: one at a time, with progress, and what is left after a failure staying in place. */
export function useCreatorSave({ app, assetService, libraryFailed, mode, collection, staysInCollection, editTokens, keepsDraft, handed, playerCharacters, previews, statblockRow, signal, allowed, onStored, onSaved }: CreatorSaveOptions): CreatorSave {
  const [saveError, setSaveError] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const progress = useProgressSource();
  const { report, clear: clearProgress } = progress;
  // Creating opens with the draft a closed creator left, which the saves before may have stored some of.
  const owner = handed?.owner ?? mode;
  const doubted = useDoubtedCards(owner, previews.removeMany, handed?.onCreated);
  const draft = useSettledDraft(mode, keepsDraft, { app, assetService, failed: libraryFailed }, doubted.stored, owner);
  const { settle } = draft;

  const submit = useCallback(async (): Promise<void> => {
    if (!allowed || isSubmitting || draft.phase !== 'settled' || !assetService || !app || previews.previews.length === 0) return;
    const total = previews.previews.length;
    setIsSubmitting(true);
    setSaveError('');
    setSaveFailed(false);
    const savedTokens: SavedToken[] = [];
    // Counted as batches register: a save that cannot tell whether it registered its last batch throws instead of counting.
    let registered = 0;
    previews.preparedSave?.pause();
    try {
      const run = saveTokenPreviews({
        app,
        assetService,
        mode,
        previews: previews.previews,
        collection,
        staysInCollection,
        tags: [],
        onSaved: (ids) => { registered += ids.length; previews.removeMany(ids); },
        onUnsettled: doubted.keep,
        signal,
        editTokens,
        onCreated: handed?.onCreated,
        playerCharacters,
        waitForOptimized: previews.waitForOptimized,
        preparedSave: previews.preparedSave,
        onProgress: report,
        onTokensSaved: (tokens) => savedTokens.push(...tokens),
      });
      // A creator open through a save in doubt ends as one opened after it does: the previews the library holds count as saved.
      const settled = (keepsDraft ? keepCreatorSave(mode, run) : run).catch(async (error: unknown) => {
        if (!(error instanceof AssetRegistrationUncertainError)) throw error;
        return registered + await settle();
      });
      handed?.onSaving(settled);
      const saved = await settled;
      // `saveTokenPreviews` / `saveEditedPreviews` already trigger REFRESH_ASSETS when anything changed; trigger here only for newly settled drafts.
      if (!editTokens && saved > registered) app.workspace.trigger(REFRESH_ASSETS);
      if (saved > 0) onStored?.();
      // A save its creator's close stopped closes nothing: the creator open by now is another one.
      if (signal.aborted) return;
      if (saved === total) {
        onSaved();
      } else {
        setSaveFailed(true);
        // While a draft is in doubt the footer says so; "the others stay here" is not true of it once it settles or goes.
        if (saved > 0 && (editTokens || !hasUnsettledPreviews(owner))) setSaveError(t('creator.savedSome', { saved, total }));
      }
    } catch (error) {
      setSaveFailed(true);
      setSaveError(error instanceof Error ? error.message : t('creator.savePreviewsFailed'));
    } finally {
      // Tokens registered before a failure get their statblocks too.
      statblockRow.createFor(savedTokens);
      previews.preparedSave?.resume();
      setIsSubmitting(false);
      clearProgress();
    }
  }, [allowed, isSubmitting, draft.phase, settle, app, assetService, collection, staysInCollection, editTokens, keepsDraft, handed, owner, doubted.keep, mode, playerCharacters, onStored, onSaved, previews, signal, report, clearProgress, statblockRow]);

  const clear = useCallback((): void => {
    setIsSubmitting(false);
    clearProgress();
    setSaveError('');
    setSaveFailed(false);
  }, [clearProgress]);

  return {
    isSubmitting,
    saveError: draft.phase === 'unknown' ? t('recovery.uncertain') : saveError,
    saveFailed,
    saveBlocked: draft.phase !== 'settled',
    settling: draft.phase === 'waiting' || draft.phase === 'checking',
    progress,
    submit,
    clear,
    forget: draft.forget,
  };
}
