import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MarkdownRenderChild, type App, type MarkdownPostProcessorContext, type Plugin } from 'obsidian';
import type { OffMapRolls } from '../../services/statblockRolls';
import { STATBLOCK_FENCE_LANGUAGE } from '../notes/statblockSource';
import { FenceStatblock } from './FenceStatblock';
import { OffMapRollsContext } from './shared/offMapRolls';

export { STATBLOCK_FENCE_LANGUAGE };

/** Opens the statblock editor for a note; the plugin hands it in, so the fence never loads the editor itself. */
export type FenceEditAction = (path: string) => void;

/** Where the dice of a statblock drawn in a note in `doc`'s window show the rolls no map on screen there shows: the note's own dice display. */
export type FenceRolls = (doc: Document) => OffMapRolls;

/** What the plugin hands a fence, so the fence never loads the editor or the note dice itself. */
export interface FenceActions {
  onEdit?: FenceEditAction | undefined;
  rolls?: FenceRolls | undefined;
}

/**
 * The statblock of the note a fence stands in, drawn while the fence is on
 * screen (also in a native note's link preview, statblockLinkPreview.ts). The
 * fence holds no data: the note's frontmatter is the statblock, so whatever
 * the fence's body says is ignored.
 */
export class StatblockFenceChild extends MarkdownRenderChild {
  private root: Root | null = null;

  constructor(
    containerEl: HTMLElement,
    private readonly app: App,
    private notePath: string,
    private readonly actions: FenceActions = {},
  ) {
    super(containerEl);
  }

  onload(): void {
    this.containerEl.addClass('atlas-statblock-fence');
    this.root = createRoot(this.containerEl);
    this.draw();
    // An open note that is renamed keeps its rendered sections: the fence follows its note.
    const ref = this.app.vault.on('rename', (file, oldPath) => {
      if (oldPath !== this.notePath) return;
      this.notePath = file.path;
      this.draw();
    });
    this.register(() => this.app.vault.offref(ref));
  }

  private draw(): void {
    const { onEdit, rolls } = this.actions;
    const statblock = React.createElement(FenceStatblock, { app: this.app, path: this.notePath, onEdit });
    const offMap = rolls?.(this.containerEl.ownerDocument) ?? null;
    this.root?.render(React.createElement(OffMapRollsContext.Provider, { value: offMap }, statblock));
  }

  onunload(): void {
    // Obsidian may unload the section while React is rendering (a note shown inside an Atlas panel), where React refuses to unmount.
    const root = this.root;
    this.root = null;
    if (root) queueMicrotask(() => root.unmount());
  }
}

/**
 * Renders an `atlas-statblock` fence: the statblock of the note it is in, with Edit statblock where `onEdit` is given.
 * Its dice roll and its Counters pips press into the note, as in the statblock beside the note.
 */
export function statblockFenceProcessor(app: App, actions?: FenceActions): (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => void {
  return (_source, el, ctx) => {
    ctx.addChild(new StatblockFenceChild(el, app, ctx.sourcePath, actions));
  };
}

/** Registers the note fence; Obsidian removes the processor when the plugin unloads. */
export function registerStatblockFence(plugin: Pick<Plugin, 'app' | 'registerMarkdownCodeBlockProcessor'>, actions?: FenceActions): void {
  plugin.registerMarkdownCodeBlockProcessor(STATBLOCK_FENCE_LANGUAGE, statblockFenceProcessor(plugin.app, actions));
}
