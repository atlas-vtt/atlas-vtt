import React, { useEffect } from 'react';
import type { App } from 'obsidian';
import { CreateCollectionModal } from '../packages/components/asset-manager/CreateCollectionModal';
import { AtlasUIContext } from '../react/root/AtlasUIContext';
import { AssetService, type CollectionMetadata } from '../services/AssetService';
import { systemPresetsOf } from '../services/mapCollectionRules';
import { showHostedDialog } from '../statblocks/editor/hostedDialog';
import { collectionStatblockRoles } from '../statblocks/roles/collectionStatblockRoles';
import type { SystemPreset } from '../types/systemPresetTypes';
import { roleSummaries } from './apiGameSystems';
import { stillRunning, type Running } from './apiRunning';
import type { CollectionSummary } from './apiTypes';

/** The collection's system where it is one Atlas still knows; a deleted user preset leaves an id that names none. */
function summary(collection: CollectionMetadata, presets: readonly SystemPreset[]): CollectionSummary {
  const settings = collection.settings ?? {};
  const id = settings.systemPresetId;
  return Object.freeze({
    id: collection.id,
    name: collection.name,
    systemId: id !== undefined && presets.some((preset) => preset.id === id) ? id : null,
    statblockRoles: roleSummaries(collectionStatblockRoles(settings, presets)),
  });
}

/** `collections.list`: the loaded index's collections, in the asset manager's order. */
export function collectionSummaries(app: App): readonly CollectionSummary[] {
  const presets = systemPresetsOf(app);
  return Object.freeze(AssetService.getInstance(app).loadedCollections().map((collection) => summary(collection, presets)));
}

/** `collections.defaultId`: the default collection once the index is loaded. */
export function defaultCollectionId(app: App): string | null {
  const assets = AssetService.getInstance(app);
  const id = assets.getDefaultCollectionId();
  return assets.loadedCollections().some((collection) => collection.id === id) ? id : null;
}

interface NewCollectionDialogProps {
  app: App;
  existingNames: readonly string[];
  onCreated: (collectionId: string) => void;
  /** The dialog went, also without being closed: taken away with its window or with Atlas. */
  onGone: () => void;
  onClose: () => void;
}

function NewCollectionDialog({ app, existingNames, onCreated, onGone, onClose }: NewCollectionDialogProps): React.JSX.Element {
  useEffect(() => onGone, [onGone]);
  return (
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <CreateCollectionModal existingNames={existingNames} onCreated={onCreated} onClose={onClose} />
    </AtlasUIContext.Provider>
  );
}

/** `collections.createWithDialog`: the asset manager's New collection dialog over the window in front. */
export async function createCollectionWithDialog(app: App, running: Running): Promise<CollectionSummary | null> {
  const assets = AssetService.getInstance(app);
  const existingNames = (await stillRunning(running, assets.getCollections())).map((collection) => collection.name);
  return new Promise((resolve) => {
    let settled = false;
    const settle = (made: CollectionSummary | null): void => {
      if (settled) return;
      settled = true;
      resolve(made);
    };
    const created = (collectionId: string): void => {
      const collection = assets.loadedCollections().find((each) => each.id === collectionId);
      settle(collection ? summary(collection, systemPresetsOf(app)) : null);
    };
    const gone = (): void => settle(null);
    showHostedDialog(activeDocument, 'atlas-vtt-plugin atlas-api-collection-host', (close) => (
      <NewCollectionDialog key="new-collection" app={app} existingNames={existingNames} onCreated={created} onGone={gone} onClose={() => { gone(); close(); }} />
    ));
  });
}
