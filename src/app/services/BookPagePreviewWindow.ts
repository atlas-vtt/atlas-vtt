import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { WorkspaceLeaf } from 'obsidian';
import { bookProvider } from '../books/bookProvider';
import { openBookPage } from '../books/bookPageLinks';
import { t } from '../i18n';
import { everyLevelObjects } from '../levels/levelObjects';
import { viewFrame } from '../packages/components/primitives/useKeepInView';
import type { ViewAtlasStore } from '../storeFactory';
import type { PinnedPagePreview, PreviewWindowLayout } from '../stores/pinnedNotePreviewSlice';
import { bookPageSubpath, pinBookPage, samePinLink, type BookPageLink } from '../types/pinLinkTypes';
import { BookPagePreviewControls } from './BookPagePreviewControls';
import { DEFAULT_PAGE_ASPECT, fitPageSizeToAspect, initialPagePreviewSize, wheelZoomFactor, zoomPagePreviewLayout } from './bookPagePreviewLayout';
import type { IPreviewWindow, NotePreviewUIManager, PreviewAnchorRef } from './NotePreviewUIManager';
import { startPreviewWindowDrag, type PreviewWindowReach } from './previewWindowControls';
import { PreviewWindowPlacement, previewReach } from './previewWindowLayout';
import { NOTE_PREVIEW_LAYER_CLASS } from './uiLayers';

/** Pointer travel before a press anywhere on a pinned page turns into a drag, so clicks still work. */
const DRAG_THRESHOLD = 4;
/** Quiet time after a wheel zoom on a pinned preview before saving its layout with the map. */
const STATE_SAVE_DELAY_MS = 250;

export type FollowPinLink = (onChange: (next: BookPageLink | null) => void) => () => void;

/** Follows a pin's book-page link in `store`, reporting `null` when removed or edited away from a book page. */
export function followPinLink(store: ViewAtlasStore, pinId: string): FollowPinLink {
  return (onChange) => store.subscribe(
    (state) => {
      const pin = everyLevelObjects(state).pins[pinId];
      return pin ? pinBookPage(pin) : null;
    },
    onChange,
    { equalityFn: (a, b) => samePinLink(a ?? undefined, b ?? undefined) },
  );
}

export interface BookPagePreviewOptions {
  readonly initialPos?: { readonly x: number; readonly y: number };
  readonly sourceLeaf?: WorkspaceLeaf | null;
  readonly pinned?: PinnedPagePreview;
  readonly followPin?: FollowPinLink;
}

/**
 * Floating Ctrl/Cmd+hover preview window for a pin linked to a book page: rendered by the registered book provider
 * with no reader UI, zoomed by wheel/pinch within the map view, pinned via the top-right hover button to drag from
 * anywhere on the page, and dismissed automatically on unpin unless Mod is held.
 */
export class BookPagePreviewWindow implements IPreviewWindow {
  public readonly notePath = '';
  public element: HTMLElement | null = null;
  public originatingPin: PreviewAnchorRef | null;

  private wrapperEl: HTMLDivElement | null = null;
  private mountRootEl: HTMLElement | null = null;
  private placement: PreviewWindowPlacement | null = null;
  private controlsRoot: Root | null = null;
  private isPinned = false;
  private canOpen = false;
  private aspect = DEFAULT_PAGE_ASPECT;
  private initialPos: { readonly x: number; readonly y: number } | undefined;
  private removePage: (() => void) | null = null;
  private stopDrag: (() => void) | null = null;
  private stopFollowingPin: (() => void) | null = null;
  private stateSaveTimer: number | null = null;
  private closed = false;

  constructor(
    private readonly link: BookPageLink,
    originatingPin: PreviewAnchorRef,
    private readonly manager: NotePreviewUIManager,
    options: BookPagePreviewOptions = {},
  ) {
    this.originatingPin = originatingPin;
    this.initialPos = options.initialPos;
    const preferred = options.sourceLeaf?.view?.containerEl;
    this.mountRootEl = preferred?.closest<HTMLElement>('.workspace-leaf') ?? preferred ?? manager.mapViewElement() ?? activeDocument.body;
    this.render(options.pinned);
    this.stopFollowingPin = options.followPin?.((next) => {
      if (!next || !samePinLink(next, this.link)) {
        if (!next) this.manager.handlePreviewDismissed(this);
        this.hide(true);
      }
    }) ?? null;
  }

  public getIsPinned(): boolean { return this.isPinned; }

  public setPosition(x: number, y: number): void {
    this.initialPos = { x, y };
    this.placement?.placeNearPointer(x, y);
  }

  public saveStateNow(): void {
    this.cancelStateSave();
    if (this.isPinned) this.manager.handlePreviewStateChanged(this);
  }

  public toPinnedPagePreview(): PinnedPagePreview | null {
    const layout = this.placement?.getLayout();
    return this.isPinned && layout && this.originatingPin ? { anchorId: this.originatingPin.id, kind: 'book-page', ...layout } : null;
  }

  public hide(force?: boolean): void {
    if (this.closed || (!force && this.isPinned)) return;
    this.closed = true;
    this.cancelStateSave();
    this.removePage?.();
    this.removePage = null;
    this.stopFollowingPin?.();
    this.stopFollowingPin = null;
    this.stopDrag?.();
    this.stopDrag = null;
    this.placement?.destroy();
    this.placement = null;
    const root = this.controlsRoot;
    this.controlsRoot = null;
    if (root) window.setTimeout(() => root.unmount(), 0);
    const wrapper = this.wrapperEl;
    this.wrapperEl = null;
    (wrapper ?? this.element)?.remove();
    this.element = null;
    this.manager.handlePreviewClosed(this);
  }

  private bounds(): { width: number; height: number } {
    return { width: this.mountRootEl?.clientWidth ?? 0, height: this.mountRootEl?.clientHeight ?? 0 };
  }

  private render(pinned?: PinnedPagePreview): void {
    const root = this.mountRootEl ?? activeDocument.body;
    const layer = root.querySelector<HTMLElement>(`.${NOTE_PREVIEW_LAYER_CLASS}`) ?? root;
    this.wrapperEl = layer.createDiv({ cls: 'atlas-vtt-plugin atlas-vtt-root' });
    const element = this.wrapperEl.createDiv({ cls: 'atlas-page-preview-window' });
    element.setAttribute('tabindex', '-1');
    this.element = element;
    this.placement = new PreviewWindowPlacement(element, root);

    const host = element.createDiv({ cls: 'atlas-page-preview__host' });
    const skeleton = element.createDiv({ cls: 'atlas-page-preview__skeleton' });
    skeleton.setAttribute('role', 'status');
    skeleton.setAttribute('aria-label', t('preview.pageLoading'));
    element.createDiv({ cls: 'atlas-page-preview__unavailable', text: t('preview.pageUnavailable') });
    this.controlsRoot = createRoot(element.createDiv({ cls: 'atlas-page-preview__controls-root' }));

    if (pinned) {
      this.placement.restore(pinned);
      this.isPinned = true;
      element.classList.add('is-pinned');
    } else {
      const size = initialPagePreviewSize(this.bounds(), this.aspect);
      element.style.width = `${size.width}px`;
      element.style.height = `${size.height}px`;
      if (this.initialPos) this.placement.placeNearPointer(this.initialPos.x, this.initialPos.y);
    }

    element.addEventListener('wheel', (event) => this.onWheel(event), { capture: true, passive: false });
    element.addEventListener('pointerdown', (event) => this.onPointerDown(event));
    this.mountPage(host);
    this.renderControls();
  }

  private mountPage(host: HTMLElement): void {
    const provider = bookProvider.get();
    this.canOpen = provider?.openAt !== undefined;
    if (!provider?.showPage) {
      this.canOpen = false;
      this.element?.classList.add('is-unavailable');
      return;
    }
    this.removePage = provider.showPage(this.link.book, bookPageSubpath(this.link), host, {
      sized: (aspect) => this.onPageSized(aspect),
      drawn: () => { this.element?.classList.add('is-drawn'); },
      failed: () => {
        this.canOpen = false;
        this.element?.classList.add('is-unavailable');
        this.renderControls();
      },
    });
  }

  private onPageSized(aspect: number): void {
    if (!this.element || this.closed) return;
    this.aspect = aspect;
    this.applyLayout(fitPageSizeToAspect(this.currentLayout(), this.bounds(), aspect));
    if (!this.isPinned && this.initialPos) this.placement?.placeNearPointer(this.initialPos.x, this.initialPos.y);
    else if (this.isPinned) this.placement?.recordCurrent();
  }

  private onWheel(event: WheelEvent): void {
    if (!this.element || this.closed) return;
    event.preventDefault();
    event.stopPropagation();
    const current = this.currentLayout();
    const area = this.mountRootEl?.getBoundingClientRect();
    const pointer = area ? { x: event.clientX - area.left, y: event.clientY - area.top } : null;
    this.initialPos = undefined;
    this.applyLayout(zoomPagePreviewLayout(current, this.bounds(), this.aspect, wheelZoomFactor(event, current.height || 400), pointer));
    if (this.isPinned) {
      this.placement?.recordCurrent();
      this.scheduleStateSave();
    }
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.element || !this.isPinned || event.button !== 0) return;
    const element = this.element;
    const reach: PreviewWindowReach = {
      reach: () => {
        const controls = element.querySelector<HTMLElement>('.atlas-page-preview__controls');
        return previewReach(controls ? controls.getBoundingClientRect() : element.getBoundingClientRect(), element.getBoundingClientRect());
      },
      frame: () => viewFrame(element),
    };
    this.stopDrag?.();
    this.stopDrag = startPreviewWindowDrag(element, event, reach, () => {
      this.stopDrag = null;
      this.placement?.recordMove();
      this.saveStateNow();
    }, DRAG_THRESHOLD);
  }

  private togglePin(): void {
    if (this.closed) return;
    this.isPinned = !this.isPinned;
    this.element?.classList.toggle('is-pinned', this.isPinned);
    this.renderControls();
    if (this.isPinned) {
      this.initialPos = undefined;
      this.placement?.recordCurrent();
      this.manager.handlePreviewStateChanged(this);
      return;
    }
    this.cancelStateSave();
    this.placement?.clear();
    this.manager.handlePreviewStateChanged(this);
    // No close button: unpinning lets the preview disappear unless Mod is currently held.
    if (!this.manager.isModDown()) this.hide();
  }

  private openInBook(): void {
    if (!openBookPage(this.link)) return;
    // Opening in the reader hands the page over from the map preview to the book panel, even when pinned.
    if (this.isPinned) {
      this.isPinned = false;
      this.cancelStateSave();
      this.placement?.clear();
      this.manager.handlePreviewDismissed(this);
    }
    this.hide(true);
  }

  private renderControls(): void {
    this.controlsRoot?.render(React.createElement(BookPagePreviewControls, {
      pinned: this.isPinned,
      canOpen: this.canOpen,
      onTogglePin: () => this.togglePin(),
      onOpen: () => this.openInBook(),
    }));
  }

  private currentLayout(): PreviewWindowLayout {
    const element = this.element;
    if (!element) return { left: 0, top: 0, width: 0, height: 0 };
    return {
      left: element.offsetLeft || parseFloat(element.style.left) || 0,
      top: element.offsetTop || parseFloat(element.style.top) || 0,
      width: element.offsetWidth || parseFloat(element.style.width) || 320,
      height: element.offsetHeight || parseFloat(element.style.height) || 420,
    };
  }

  private applyLayout(layout: PreviewWindowLayout): void {
    if (!this.element) return;
    this.element.style.left = `${layout.left}px`;
    this.element.style.top = `${layout.top}px`;
    this.element.style.width = `${layout.width}px`;
    this.element.style.height = `${layout.height}px`;
  }

  private scheduleStateSave(): void {
    if (!this.isPinned) return;
    this.cancelStateSave();
    this.stateSaveTimer = window.setTimeout(() => this.saveStateNow(), STATE_SAVE_DELAY_MS);
  }

  private cancelStateSave(): void {
    if (this.stateSaveTimer === null) return;
    window.clearTimeout(this.stateSaveTimer);
    this.stateSaveTimer = null;
  }
}
