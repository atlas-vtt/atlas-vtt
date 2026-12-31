import { App } from 'obsidian';
import { createRoot, Root } from 'react-dom/client';
import React from 'react';
import AssetManager from '../packages/components/asset-manager/AssetManager';
import { AtlasUIContext } from '../react/root/AtlasUIContext';
import { ContextMenuProvider } from '../react/root/ContextMenuContext';
import type { Tab } from '../packages/components/asset-manager/types';
import { portalHost } from '../host/portalHost';
import type { ExternalImport } from './collectionBundle/externalImport';
import type { AssetManagerShow } from '../api/apiTypes';

export class GlobalAssetManagerService {
  private app: App;
  private root: Root | null = null;
  private container: HTMLDivElement | null = null;
  private isOpen: boolean = false;
  private initialTab: Tab | undefined;
  private show: AssetManagerShow | undefined;
  private pendingImport: ExternalImport | undefined;
  /** Raised by every request for the Armarium while open; 0 opens the library. */
  private armariumRequest = 0;
  /** The Armarium page the newest request asked for (a listing a share just published); the store's front where none. */
  private armariumPage: string | undefined;

  constructor(app: App) {
    this.app = app;
  }

  open(tab?: 'scenes' | 'maps' | 'campaigns' | 'characters' | 'tokens' | 'party' | 'encounters' | 'books', show?: AssetManagerShow): void {
    if (this.isOpen) {
      // If already open, just update the tab
      this.close();
    }

    const mappedTab: Tab | undefined =
      tab === 'campaigns' ? 'encounters' :
      tab === 'characters' ? 'tokens' :
      tab;
    this.initialTab = mappedTab;
    this.show = show;
    this.isOpen = true;

    // Create container
    this.container = portalHost().createDiv();
    this.container.addClasses(['atlas-vtt-plugin', 'atlas-global-asset-manager-container']);

    this.root = createRoot(this.container);
    this.render(this.root, true);
  }

  /** Shows the Armarium in the open window, which stays mounted, or in one opened for it: its front, or `page`. */
  openArmarium(page?: string): void {
    if (!this.isOpen || !this.root) this.open();
    this.armariumRequest += 1;
    this.armariumPage = page;
    if (this.root) this.render(this.root, true);
  }

  /**
   * Shows the import review of an Armarium install over the Armarium: in the open window, or in one opened for it.
   * Only for a bundle no open asset manager took (`ArmariumHosts`). Nothing is imported unless the GM confirms.
   */
  importBundle(pending: ExternalImport): void {
    this.pendingImport = pending;
    this.openArmarium();
  }

  /** No ViewStoreProvider: there is no map view here, the asset manager reads the store optionally. */
  private render(root: Root, isOpen: boolean, onExitComplete?: () => void): void {
    const contextValue = {
      app: this.app,
      view: null,
      pixiApp: null,
      renderer: null,
      isPlayerMode: false,
      setPlayerMode: () => {}
    };
    root.render(
      React.createElement(AtlasUIContext.Provider, {
        value: contextValue,
        children: React.createElement(ContextMenuProvider, {
          children: React.createElement(AssetManager, {
            isOpen,
            onClose: () => this.close(),
            ...(onExitComplete ? { onExitComplete } : {}),
            ...(this.initialTab ? { initialTab: this.initialTab } : {}),
            ...(this.show ? { show: this.show } : {}),
            ...(this.pendingImport ? { pendingImport: this.pendingImport } : {}),
            ...(this.armariumRequest > 0 ? { armariumRequest: this.armariumRequest } : {}),
            ...(this.armariumPage ? { armariumPage: this.armariumPage } : {})
          })
        })
      })
    );
  }

  /** Plays the closing animation, then unmounts. */
  close(): void {
    const root = this.root;
    const container = this.container;
    this.root = null;
    this.container = null;
    this.isOpen = false;
    this.initialTab = undefined;
    this.show = undefined;
    this.pendingImport = undefined;
    this.armariumRequest = 0;
    this.armariumPage = undefined;
    if (!root) {
      container?.remove();
      return;
    }
    this.render(root, false, () => {
      // AnimatePresence fires onExitComplete while React is still committing; unmount after the commit finishes.
      queueMicrotask(() => {
        root.unmount();
        container?.remove();
      });
    });
  }

  isModalOpen(): boolean {
    return this.isOpen;
  }
}
