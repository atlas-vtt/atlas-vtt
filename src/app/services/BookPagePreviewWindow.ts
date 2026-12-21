import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { WorkspaceLeaf } from 'obsidian';
import { bookProvider } from '../books/bookProvider';
import { openBookPage } from '../books/bookPageLinks';
import { t } from '../i18n';
import type { PinnedPagePreview } from '../stores/pinnedNotePreviewSlice';
import { bookPageSubpath, samePinLink, type BookPageLink } from '../types/pinLinkTypes';
import { isElement } from '../utils/guards';
import { BookPagePreviewControls } from './BookPagePreviewControls';
import { createPagePreviewShell, DEFAULT_PAGE_ASPECT, fitPageSizeToAspect, initialPagePreviewSize, readPagePreviewLayout, startBookPageDrag, wheelZoomFactor, writePagePreviewLayout, zoomPagePreviewLayout } from './bookPagePreviewLayout';
import { bindPagePreviewHotkeys, followPinLink, ownsPagePreviewHotkey, pagePreviewHotkey, pageStashFlight, registerPageStash, type FollowPinLink } from './bookPagePreviewStash';
import type { IPreviewWindow, NotePreviewUIManager, PreviewAnchorRef } from './NotePreviewUIManager';
import { PreviewWindowPlacement } from './previewWindowLayout';

export { followPinLink, type FollowPinLink };

/** Pointer travel before a press anywhere on a pinned page turns into a drag, so clicks still work. */
const DRAG_THRESHOLD = 4;
/** Quiet time after a wheel zoom on a pinned preview before saving its layout with the map. */
const STATE_SAVE_DELAY_MS = 250;

export interface BookPagePreviewOptions {
  readonly initialPos?: { readonly x: number; readonly y: number };
  readonly sourceLeaf?: WorkspaceLeaf | null;
  readonly pinned?: PinnedPagePreview;
  readonly followPin?: FollowPinLink;
  readonly stashLabel?: () => string;
}

/**
 * Floating Ctrl/Cmd+hover preview window for a pin linked to a book page: rendered by the registered book provider
 * with no reader UI, zoomed by wheel/pinch within the map view, pinned via the top-right hover button to drag from
 * anywhere on the page, stashable into the book stash (`M`), and dismissed via unpin or `W`.
 */
export class BookPagePreviewWindow implements IPreviewWindow {
  public readonly notePath = '';
  public element: HTMLElement | null = null;
  public originatingPin: PreviewAnchorRef | null;

  private wrapperEl: HTMLDivElement | null = null;
  private hostEl: HTMLElement | null = null;
  private mountRootEl: HTMLElement | null = null;
  private placement: PreviewWindowPlacement | null = null;
  private controlsRoot: Root | null = null;
  private isPinned = false;
  private isStashed = false;
  private pendingStash = false;
  private canOpen = false;
  private canStash = false;
  private aspect = DEFAULT_PAGE_ASPECT;
  private initialPos: { readonly x: number; readonly y: number } | undefined;
  private readonly stashLabel: () => string;
  private removePage: (() => void) | null = null;
  private removeStash: (() => void) | null = null;
  private stopDrag: (() => void) | null = null;
  private stopKeys: (() => void) | null = null;
  private stopProvider: (() => void) | null = null;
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
    this.stashLabel = options.stashLabel ?? (() => t('pin.bookPage', { page: this.link.page }));
    const preferred = options.sourceLeaf?.view?.containerEl ?? manager.mapViewElement();
    this.mountRootEl = preferred?.closest<HTMLElement>('.workspace-leaf') ?? preferred ?? activeDocument.body;
    this.render(options.pinned);
    this.stopFollowingPin = options.followPin?.((next) => {
      if (!next || !samePinLink(next, this.link)) {
        this.manager.handlePreviewDismissed(this);
        this.hide(true);
      }
    }) ?? null;
  }

  public getIsPinned(): boolean { return this.isPinned; }
  public getIsStashed(): boolean { return this.isStashed || this.pendingStash; }
  public setPosition(x: number, y: number): void { this.initialPos = { x, y }; this.placement?.placeNearPointer(x, y); }
  public saveStateNow(): void { this.cancelStateSave(); if (this.isPinned) this.manager.handlePreviewStateChanged(this); }

  public toPinnedPagePreview(): PinnedPagePreview | null {
    const layout = this.placement?.getLayout();
    if (!this.isPinned || !layout || !this.originatingPin) return null;
    return { anchorId: this.originatingPin.id, kind: 'book-page', ...layout, ...((this.isStashed || this.pendingStash) && { stashed: true }) };
  }

  public stash(save = true): void {
    if (this.closed || !this.isPinned || this.isStashed || !bookProvider.get()?.stashPage) return;
    const wasDragging = this.element?.classList.contains('is-dragging') ?? false;
    this.stopDrag?.(); this.stopDrag = null;
    if (wasDragging) this.placement?.recordMove();
    const host = this.hostEl;
    this.isStashed = true;
    this.cancelStateSave();
    const remove = registerPageStash(this.link.book, this.stashLabel(), host, {
      onShow: () => { this.removeStash = null; this.unstash(); },
      onClose: () => { this.removeStash = null; this.closeAndUnpin(); },
    }, pageStashFlight(this.element, this.mountRootEl, this.placement, save));
    if (!this.closed && this.isStashed && remove) {
      this.element?.classList.add('is-stashed');
      this.removeStash = remove;
      if (save) this.manager.handlePreviewStateChanged(this);
    } else {
      this.isStashed = false;
      this.element?.classList.remove('is-stashed');
      remove?.();
    }
  }

  public unstash(): void {
    if (this.closed || (!this.isStashed && !this.pendingStash)) return;
    this.dropStash();
    this.isStashed = this.pendingStash = false;
    if (this.element) { this.element.classList.add('is-restored'); this.element.classList.remove('is-stashed'); }
    this.manager.handlePreviewStateChanged(this);
    this.manager.raiseZIndex(this);
    this.focusWindow();
  }

  public hide(force?: boolean): void {
    if (this.closed || (!force && this.isPinned)) return;
    this.closed = true;
    this.dropStash();
    this.isStashed = this.pendingStash = false;
    this.cancelStateSave();
    this.removePage?.(); this.removePage = null;
    this.stopFollowingPin?.(); this.stopDrag?.(); this.stopKeys?.(); this.stopProvider?.();
    this.stopFollowingPin = this.stopDrag = this.stopKeys = this.stopProvider = null;
    this.placement?.destroy(); this.placement = null;
    const root = this.controlsRoot; this.controlsRoot = null;
    if (root) window.setTimeout(() => root.unmount(), 0);
    const wrapper = this.wrapperEl; this.wrapperEl = null;
    (wrapper ?? this.element)?.remove();
    this.hostEl = this.element = null;
    this.manager.handlePreviewClosed(this);
  }

  private bounds(): { width: number; height: number } { return { width: this.mountRootEl?.clientWidth ?? 0, height: this.mountRootEl?.clientHeight ?? 0 }; }

  private render(pinned?: PinnedPagePreview): void {
    const root = this.mountRootEl ?? activeDocument.body;
    const { wrapperEl, element, hostEl, controlsContainer } = createPagePreviewShell(root);
    this.wrapperEl = wrapperEl;
    this.element = element;
    this.hostEl = hostEl;
    this.placement = new PreviewWindowPlacement(element, root);
    this.controlsRoot = createRoot(controlsContainer);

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
    this.stopKeys = bindPagePreviewHotkeys(element, (event) => this.onKeyDown(event));
    this.pendingStash = Boolean(pinned?.stashed);
    if (this.pendingStash && !bookProvider.get()) element.classList.add('is-stashed');
    this.mountPage(this.hostEl);
    this.renderControls();
    if (this.pendingStash && this.canStash) { this.pendingStash = false; this.stash(false); }
    this.stopProvider = bookProvider.subscribe(() => this.onProviderChanged());
  }

  private onProviderChanged(): void {
    if (this.closed || !this.hostEl) return;
    this.removePage?.(); this.removePage = null;
    if (this.isStashed) { this.dropStash(); this.isStashed = false; this.pendingStash = true; }
    this.element?.classList.remove('is-unavailable', 'is-drawn');
    this.mountPage(this.hostEl);
    this.renderControls();
    if (this.pendingStash && this.canStash && this.isPinned) { this.pendingStash = false; this.stash(false); }
    this.element?.classList.toggle('is-stashed', this.isStashed || (this.pendingStash && !bookProvider.get()));
  }

  private mountPage(host: HTMLElement): void {
    const provider = bookProvider.get();
    this.canOpen = provider?.openAt !== undefined;
    this.canStash = provider?.stashPage !== undefined;
    if (!provider?.showPage) {
      this.canOpen = false;
      this.canStash = false;
      this.element?.classList.add('is-unavailable');
      return;
    }
    this.removePage = provider.showPage(this.link.book, bookPageSubpath(this.link), host, {
      sized: (aspect) => this.onPageSized(aspect),
      drawn: () => { this.element?.classList.add('is-drawn'); },
      failed: () => { this.canOpen = false; this.element?.classList.add('is-unavailable'); this.renderControls(); },
    });
  }

  private onPageSized(aspect: number): void {
    if (!this.element || this.closed) return;
    this.aspect = aspect;
    // Never overwrite a pinned preview's saved position/size when aspect arrives (e.g. during startup layout settle).
    if (this.isStashed || this.isPinned) return;
    writePagePreviewLayout(this.element, fitPageSizeToAspect(readPagePreviewLayout(this.element), this.bounds(), aspect));
    if (this.initialPos) this.placement?.placeNearPointer(this.initialPos.x, this.initialPos.y);
  }

  private onWheel(event: WheelEvent): void {
    if (!this.element || this.closed) return;
    event.preventDefault();
    event.stopPropagation();
    const current = readPagePreviewLayout(this.element);
    const area = this.mountRootEl?.getBoundingClientRect();
    const pointer = area ? { x: event.clientX - area.left, y: event.clientY - area.top } : null;
    this.initialPos = undefined;
    writePagePreviewLayout(this.element, zoomPagePreviewLayout(current, this.bounds(), this.aspect, wheelZoomFactor(event, current.height || 400), pointer));
    if (this.isPinned) {
      this.focusWindow();
      this.placement?.recordCurrent();
      this.scheduleStateSave();
    }
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.element || !this.isPinned || event.button !== 0) return;
    if (!isElement(event.target) || !event.target.closest('button')) this.focusWindow();
    this.stopDrag?.();
    this.stopDrag = startBookPageDrag(this.element, event, () => {
      this.stopDrag = null;
      this.placement?.recordMove();
      this.saveStateNow();
    }, DRAG_THRESHOLD);
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (this.closed || !this.isPinned || this.isStashed || !this.element || !ownsPagePreviewHotkey(this.element, event)) return;
    const action = pagePreviewHotkey(event, this.element.ownerDocument);
    if (action === 'stash' && this.canStash) { event.preventDefault(); event.stopPropagation(); this.stash(); }
    else if (action === 'close') { event.preventDefault(); event.stopPropagation(); this.closeAndUnpin(); }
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
      this.focusWindow();
      return;
    }
    this.dropStash();
    this.isStashed = this.pendingStash = false;
    this.element?.classList.remove('is-stashed');
    this.cancelStateSave();
    this.placement?.clear();
    this.manager.handlePreviewStateChanged(this);
    // No close button: unpinning lets the preview disappear unless Mod is currently held.
    if (!this.manager.isModDown()) this.hide();
  }

  private openInBook(): void {
    if (!openBookPage(this.link)) return;
    // Opening in the reader hands the page over from the map preview to the book panel, even when pinned.
    if (this.isPinned) this.closeAndUnpin();
    else this.hide(true);
  }

  private closeAndUnpin(): void {
    if (this.closed) return;
    this.dropStash();
    this.isPinned = this.isStashed = this.pendingStash = false;
    this.cancelStateSave();
    this.placement?.clear();
    this.manager.handlePreviewDismissed(this);
    this.hide(true);
  }

  private dropStash(): void { const remove = this.removeStash; this.removeStash = null; remove?.(); }
  private focusWindow(): void { if (this.element && !this.closed && !this.isStashed) this.element.focus({ preventScroll: true }); }
  private cancelStateSave(): void { if (this.stateSaveTimer !== null) { window.clearTimeout(this.stateSaveTimer); this.stateSaveTimer = null; } }
  private scheduleStateSave(): void { if (!this.isPinned) return; this.cancelStateSave(); this.stateSaveTimer = window.setTimeout(() => this.saveStateNow(), STATE_SAVE_DELAY_MS); }

  private renderControls(): void {
    this.controlsRoot?.render(React.createElement(BookPagePreviewControls, {
      pinned: this.isPinned, canOpen: this.canOpen, canStash: this.canStash,
      onTogglePin: () => this.togglePin(), onOpen: () => this.openInBook(), onStash: () => this.stash(),
    }));
  }
}
