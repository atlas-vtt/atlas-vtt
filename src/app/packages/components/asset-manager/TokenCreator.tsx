import { AssetService } from '../../../services/AssetService';
import { StatblockImportContent } from './statblock-import/StatblockImportContent';
import { VaultImageContent } from './vault-images/VaultImageContent';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Upload } from 'lucide-react';
import { cn } from '../../../../utils/cn';
import { useAtlasUI } from '../../../react/root/AtlasUIContext';
import { CreatorRingContext } from '../../../ringPanel/creatorCards';
import { RingSidebar } from '../../../ringPanel/RingSidebar';
import { useRingDefaults } from '../../../ringPanel/cardFrame';
import { useCreatorPictures } from './token-creator/useCreatorPictures';
import { CloseButton } from '../primitives/CloseButton';
import { dialogOverlayMotion, useDialogWindowVariants } from '../primitives/dialogMotion';
import { useFocusTrap } from '../primitives/useFocusTrap';
import { TokenCreatorFooter } from './token-creator/TokenCreatorFooter';
import { TokenCreatorRail } from './token-creator/TokenCreatorRail';
import { SelectionBar } from './token-creator/SelectionBar';
import { creatorFormats } from './token-creator/creatorFormats';
import { CreatorPreviewPane } from './token-creator/CreatorPreviewPane';
import { useAssetCatalog } from './token-creator/useAssetCatalog';
import { useAssetTags } from './token-creator/useAssetTags';
import { useTokenPreviews } from './token-creator/useTokenPreviews';
import { awaitsWholeArt } from './token-creator/previewItems';
import { useStoredArt } from './token-creator/useStoredArt';
import { useReplacedPicture } from './token-creator/useReplacedPicture';
import { useStatblockRow } from './token-creator/useStatblockRow';
import { useCreatorSave } from './token-creator/useCreatorSave';
import { useCreatorKeys } from './token-creator/useCreatorKeys';
import { useFocusReturn } from './hooks/useFocusReturn';
import { isUvttFileName } from '../../../import/uvtt/uvttFileNames';
import type { ImportMaps } from './hooks/useUvttImport';
import { useFileDrop } from './token-creator/useFileDrop';
import { discardCreatorDraft, keepCreatorSettings, rememberedCollection } from './token-creator/creatorDraft';
import type { CreatorMode, CreatorSource, EditTokenInput, HandedCards, PreviewImage, TokenPreview } from './token-creator/types';
import { t } from '../../../i18n';

/** No card for the ring sidebar to change: another source's list stands where the cards were, or they are not known yet. */
const NONE: readonly TokenPreview[] = [];

interface TokenCreatorProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called with every save that stored at least one asset, before the creator closes. */
  onStored?: (() => void) | undefined;
  mode?: CreatorMode;
  selectedCollection?: string;
  /** The library's tokens to edit, a card each; left out or null, the creator makes new ones. */
  editTokens?: readonly EditTokenInput[] | null;
  /** Cards of a plugin to make tokens of: only those, and closed without Create nothing is left of them. */
  handed?: HandedCards | null;
  initialSource?: CreatorSource;
  /** New tokens are player characters: the creator was opened from the Player characters tab. */
  playerCharacters?: boolean;
  /** Given to the map creator: takes the map files among the added files, which are imported at once (Universal VTT maps become scenes, videos animated maps). */
  onImportMaps?: ImportMaps;
  /** Files the creator opens with, as if they had just been dropped on it. */
  initialFiles?: readonly File[];
}

export function TokenCreator({ isOpen, onClose, onStored, mode = 'token', selectedCollection = AssetService.defaultCollectionId(), editTokens = null, handed = null, initialSource = 'images', onImportMaps, initialFiles, playerCharacters = false }: TokenCreatorProps): React.JSX.Element | null {
  const { app } = useAtlasUI();
  const { assetService, failed: libraryFailed, collections } = useAssetCatalog(app, isOpen);
  const creating = !editTokens;
  // Creating keeps its work when the creator closes (decision #11); editing a token or making a plugin's keeps nothing.
  const keepsDraft = creating && !handed;
  // One edited token has the window to itself; of several, what changes goes to the selected ones, as while creating.
  const editsOne = editTokens?.length === 1;
  const previews = useTokenPreviews(mode, keepsDraft, app, creating);
  const [source, setSource] = useState<CreatorSource>(initialSource);
  const [importController, setImportController] = useState(() => new AbortController());
  const [importRunning, setImportRunning] = useState(false);
  useEffect(() => () => importController.abort(), [importController]);
  const usingStatblocks = mode === 'token' && creating && source === 'statblocks';
  const usingVault = creating && source === 'vault';
  // A source with a pane of its own shows it in place of the previews until its images are added.
  const choosingImages = usingStatblocks || usingVault;

  const [chosenCollection, setCollection] = useState(() => (keepsDraft ? rememberedCollection(mode, selectedCollection) : selectedCollection));
  // One that is gone gives way to the first there is.
  const collection = collections.some(c => c.id === chosenCollection) ? chosenCollection : collections[0]?.id ?? chosenCollection;
  const { tags: availableTags, createTag, isCreatingTag } = useAssetTags(assetService, isOpen, collection, mode === 'map' ? 'maps' : 'tokens');
  const statblockRow = useStatblockRow(app, collection, mode === 'token' && creating, keepsDraft ? mode : undefined);
  const selectedPreviews = useMemo(() => previews.previews.filter(p => p.isSelected), [previews.previews]);
  const selectedTags = selectedPreviews[0]?.tags?.filter(tag => selectedPreviews.every(p => p.tags?.includes(tag))) ?? [];
  const queuedPaths = useMemo(() => previews.previews.flatMap(p => p.statblockPath ? [p.statblockPath] : []), [previews.previews]);
  const queuedVaultPaths = useMemo(() => previews.previews.flatMap(p => p.vaultPath ? [p.vaultPath] : []), [previews.previews]);
  const titleId = useId();
  const windowRef = useRef<HTMLDivElement>(null);
  // Tab stays in the creator, as in every dialog; the asset manager's Tab (its tabs) waits behind it.
  useFocusTrap(windowRef, isOpen);
  const windowVariants = useDialogWindowVariants();

  const previewCountRef = useRef(0);
  previewCountRef.current = previews.previews.length;

  const loadingArt = previews.previews.some(awaitsWholeArt);
  const save = useCreatorSave({
    app, assetService, libraryFailed, mode, collection, staysInCollection: !creating && collection === selectedCollection, editTokens, keepsDraft, handed, playerCharacters, previews, statblockRow, onStored,
    signal: importController.signal, allowed: !choosingImages && !isCreatingTag && !loadingArt, onSaved: onClose,
  });
  const { isSubmitting } = save;

  const { reset } = previews;
  const { clear: clearSave } = save;
  const editTokensRef = useRef(editTokens);
  editTokensRef.current = editTokens;
  const editedIds = editTokens?.map((token) => token.id).join(' ');
  useEffect(() => {
    if (!isOpen) return;
    const edited = editTokensRef.current;
    setCollection(keepsDraft ? rememberedCollection(mode, selectedCollection) : selectedCollection);
    clearSave();
    setImportController(new AbortController());
    // Creating starts from the draft a closed creator left, which the previews took as they mounted.
    if (edited) reset(edited);
    windowRef.current?.focus();
  }, [isOpen, mode, editedIds, keepsDraft, selectedCollection, reset, clearSave]);

  useEffect(() => {
    if (keepsDraft) keepCreatorSettings(mode, { collection: { openedFor: selectedCollection, chosen: collection } });
  }, [keepsDraft, mode, selectedCollection, collection]);

  // After the effect above, so files dropped to open the creator join the draft it opened with.
  const { addImages } = previews;
  const toOpenWith = useRef(handed?.images ?? initialFiles?.map((file): PreviewImage => ({ file })));
  useEffect(() => {
    const images = toOpenWith.current;
    if (!isOpen || !images?.length) return;
    toOpenWith.current = undefined;
    addImages([...images]);
  }, [isOpen, addImages]);

  const picture = useReplacedPicture(editTokens, previews, windowRef, isSubmitting);
  const handleFiles = (files: File[]): void => {
    if (!creating) {
      if (files[0]) picture.replace(files[0]);
      return;
    }
    const maps = onImportMaps ? files.filter(file => isUvttFileName(file.name)) : [];
    const images = files.filter(file => !maps.includes(file));
    // The imported scene opens and the creator closes, unless images wait here to be created by then
    if (maps.length > 0) void onImportMaps?.(maps, collection, () => previewCountRef.current > 0);
    if (images.length > 0) previews.addFiles(images);
  };
  const drop = useFileDrop(handleFiles, !choosingImages && !save.settling && !handed);
  useCreatorPictures(mode, previews);
  // Followed here once, not by each of hundreds of cards: whether a card is framed goes by it (`cardFramed`).
  const ringDefaults = useRingDefaults(app);
  useStoredArt(app, previews, ringDefaults);
  // An edited token without its whole picture asks for it again before its art can rise over its ring.
  const { choose: chooseArt } = picture;
  const ringHost = useMemo(() => ({ chooseArt, ringDefaults }), [chooseArt, ringDefaults]);
  const { isDragging } = drop;

  const canSubmit = previews.previews.length > 0 && !isSubmitting && !save.saveBlocked && !isCreatingTag && !loadingArt && assetService !== null;
  useCreatorKeys(windowRef, isOpen, isSubmitting, onClose, save.submit);
  // Closing gives focus back to what opened the creator.
  useFocusReturn(windowRef);

  // What the GM removes leaves the previews in doubt too: Create can no longer register it twice.
  const removePreviews = (ids: readonly string[]): void => {
    previews.removeMany(ids);
    save.forget(ids);
    // Nothing can be added to a plugin's cards, so without any there is nothing left to do.
    if (handed && previews.current().length === 0) onClose();
  };
  const shown = { ...previews, remove: (id: string) => removePreviews([id]), removeSelected: () => removePreviews(previews.selectedIds) };
  const addChosen = (images: PreviewImage[]): void => { previews.addImages(images); setSource('images'); };
  // A new tag of a plugin's cards is the collection's once they are created (`registeredTagNames`).
  const newTag = (tag: string): Promise<string> => Promise.resolve(availableTags.find((each) => each.toLowerCase() === tag.trim().toLowerCase()) ?? tag.trim());
  // Closing keeps the draft; this is the one way to drop it.
  const discard = (): void => {
    if (isSubmitting) return;
    previews.reset();
    discardCreatorDraft(mode);
    onClose();
  };
  const closeChooser = (): void => { importController.abort(); setImportController(new AbortController()); setSource('images'); };

  if (!isOpen) return null;

  const count = previews.previews.length;
  // While the draft settles, which previews Discard would drop is not known yet.
  const discards = keepsDraft && count > 0 && !save.settling;
  // What the sidebars change: nothing while the cards are out of view or not known yet.
  const chosen = save.settling || choosingImages ? NONE : selectedPreviews;
  const formats = creatorFormats(mode, Boolean(onImportMaps) && creating);
  const title = creating ? t(`creator.${mode}.create`) : editsOne ? t(`creator.${mode}.edit`) : t('creator.token.editMany');
  const dropLabel = creating ? t(`creator.${mode}.drop`) : picture.target !== undefined ? t('creator.replaceImage') : t('creator.token.selectOne');

  return (
    <motion.div {...dialogOverlayMotion} className="atlas-vtt-plugin atlas-vtt-root atlas-token-creator" data-token-creator="true" onClick={() => { if (!isSubmitting) onClose(); }}>
      <motion.div
        ref={windowRef}
        className={cn('atlas-token-creator__window', mode === 'token' && 'atlas-token-creator__window--rings', mode === 'token' && editsOne && 'atlas-token-creator__window--editing', isDragging && 'atlas-dragging')}
        variants={windowVariants}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        {...drop.handlers}
      >
        <TokenCreatorRail
          source={source}
          onSourceChange={next => {
            // Pressed again, a list that is open closes.
            if (next === source && choosingImages) { closeChooser(); return; }
            if (next !== 'images') setImportController(new AbortController());
            setSource(next);
          }}
          sourceDisabled={importRunning || isSubmitting || save.settling}
          mode={mode}
          editing={creating ? null : editsOne ? 'one' : 'several'}
          handed={handed !== null}
          replaceable={picture.target !== undefined}
          previews={shown}
          chosen={chosen}
          onFiles={handleFiles}
          formats={formats}
          collection={collection}
          collections={collections}
          onCollectionChange={setCollection}
          availableTags={handed ? [...new Set([...availableTags, ...handed.images.flatMap(({ tags }) => tags ?? [])])] : availableTags}
          selectedTags={selectedTags}
          onCreateTag={handed ? newTag : createTag}
          tagsDisabled={!assetService || isSubmitting || selectedPreviews.length === 0}
          onToggleTag={previews.toggleTag}
          statblocks={statblockRow}
        />

        {/* Not a <header>: inside a dialog it would be a second banner beside the asset manager's. */}
        <div className="atlas-token-creator__header">
          <h2 id={titleId}>{title}</h2>
          <CloseButton onClick={() => { if (!isSubmitting) onClose(); }} />
        </div>

        {!editsOne && !choosingImages && (count > 0 || save.settling) && <SelectionBar previews={shown} removes={creating} settling={save.settling} inert={isSubmitting} />}

        {usingStatblocks ? (
          <StatblockImportContent app={app} collection={collection} queuedPaths={queuedPaths} onAdd={addChosen} onClose={closeChooser} controller={importController} onRunningChange={setImportRunning} />
        ) : usingVault ? (
          <VaultImageContent app={app} mode={mode} queuedPaths={queuedVaultPaths} onAdd={addChosen} onClose={closeChooser} controller={importController} onRunningChange={setImportRunning} />
        ) : <CreatorRingContext.Provider value={ringHost}><CreatorPreviewPane mode={mode} previews={shown} removes={creating || editsOne} alone={mode === 'token' && editsOne} formats={formats.label} inert={isSubmitting} settling={save.settling} /></CreatorRingContext.Provider>}

        {mode === 'token' && app && (
          <CreatorRingContext.Provider value={ringHost}>
            <RingSidebar
              app={app}
              previews={chosen}
              first={save.settling ? undefined : previews.previews[0]}
              isEditing={editsOne}
              inert={isSubmitting}
              onChange={previews.changeSelectedLooks}
            />
          </CreatorRingContext.Provider>
        )}

        {!choosingImages && (
          <TokenCreatorFooter
            mode={mode}
            isEditing={!creating}
            count={count}
            settling={save.settling}
            saveError={save.saveError}
            saveFailed={save.saveFailed}
            optimization={previews.optimization}
            saving={isSubmitting}
            progress={save.progress}
            canSubmit={canSubmit}
            discards={discards}
            onCancel={discards ? discard : onClose}
            onSubmit={() => { void save.submit(); }}
          />
        )}

        {isDragging && (
          <div className="atlas-token-creator__drop-overlay">
            <div className="atlas-token-creator__drop-overlay-icon"><Upload /></div>
            <span>{dropLabel}</span>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
