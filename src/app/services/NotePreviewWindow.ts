import { App, WorkspaceLeaf, TFile, ItemView, Keymap, MarkdownRenderer, MarkdownView, Component, setIcon } from 'obsidian';
import { visibleViewport } from '../host/visibleViewport';
import { followPointer, type PointerFollow } from '../utils/pointerDrag';
import { createPinButton, showPinState, startPreviewWindowDrag, type PreviewWindowReach } from './previewWindowControls';
import { getActiveWorkspaceLeaf, suppressActiveLeaf } from '../utils/embeddedLeafFocus';
import { runInBackground } from '../utils/backgroundTask';
import { openDetachedNoteLeaf } from './detachedNoteLeaf';
import type { NotePreviewUIManager, PreviewAnchorRef } from './NotePreviewUIManager';
import type { NoteViewState, PinnedNotePreview } from '../stores/pinnedNotePreviewSlice';
import { PreviewWindowPlacement, previewReach } from './previewWindowLayout';
import { viewFrame } from '../packages/components/primitives/useKeepInView';
import { NOTE_PREVIEW_LAYER_CLASS } from './uiLayers';
import { applyNoteScroll, readNoteViewState, toOpenViewState } from './noteViewState';
import { t } from '../i18n';
import { findEditorHeading, findRenderedHeading, linkedHeading, openPinNote } from './noteHeadings';
import { NoteSectionPreview } from './notePreviewSection';
import { NoteTabViews } from '../characters/noteTabs/noteTabViews';
import { headingTitle } from '../utils/pathUtils';
import { alignHeading, holdHeadingInView } from './headingScroll';
import { isModKey } from '../keyboard/modKey';
import { scrollOnCtrlWheel } from './previewWheel';
import { deviceProfile } from '../platform/deviceProfile';
import { animatePanelIn, animatePanelOutAndRemove } from '../ui/panelMotion';

// Styles imported via styles/main.scss → note-preview-window.scss

const HEADING_FLASH_DURATION_MS = 1500;
/** Hides an embedded note view until it has been scrolled to its heading. */
const PENDING_SCROLL_CLASS = 'atlas-embedded-leaf-view--pending-scroll';
/** Scrolling and typing are saved with the map once they pause this long. */
const STATE_SAVE_DELAY_MS = 500;
/** Where a note pinned as a sheet opens as a window on desktop, which the sheet itself has no say in. */
const FIRST_WINDOW_LAYOUT = { left: 10, top: 10, width: 400, height: 400 };

export class NotePreviewWindow {
  private app: App;
  public notePath: string;
  private originalNotePath: string; // Store the original path with header
  private headerToScrollTo: string | null = null;
  public element: HTMLElement | null = null;
  private titleElement: HTMLElement | null = null;
  private parentComponent: Component;
  private isPinned: boolean = false;
  private pinButton: HTMLButtonElement | null = null;
  public originatingPin: PreviewAnchorRef | null = null;
  /** Stops a drag still under way. */
  private stopDrag: (() => void) | null = null;
  private leaf: WorkspaceLeaf | null = null;
  public static openWindows: Map<string, NotePreviewWindow> = new Map();
  private manager: NotePreviewUIManager;
  /** True when Obsidian's popover helpers own the leaf's DOM placement. */
  private usesPopover = false;
  private wrapperEl: HTMLDivElement | null = null;
  private preferredActiveLeaf: WorkspaceLeaf | null = null;
  private mountRootEl: HTMLElement | null = null;
  private placement: PreviewWindowPlacement | null = null;
  /**
   * On mobile the preview is a sheet over the map: as tall as the view at its edge, neither moved
   * nor resized, since a finger has no pointer to hang a small window beside.
   */
  private readonly sheet = deviceProfile().isMobileApp;
  /** How a reopened note was left, kept until its view is mounted and has taken it over. */
  private savedViewState: NoteViewState | null = null;
  private stateSaveTimer: number | null = null;
  private sectionPreview: NoteSectionPreview | null = null;
  private loadGeneration = 0;

  // Resize properties
  private isResizing: boolean = false;
  private resizeStartX: number = 0;
  private resizeStartY: number = 0;
  private resizeStartWidth: number = 0;
  private resizeStartHeight: number = 0;
  private resizeStartLeft: number = 0;
  private resizeStartTop: number = 0;
  private currentResizeHandle: string | null = null;
  private resizePointer: PointerFollow | null = null;

  constructor(
    app: App,
    notePath: string,
    originatingPin: PreviewAnchorRef,
    manager: NotePreviewUIManager,
    initialPos?: { x: number, y: number },
    preferredActiveLeaf?: WorkspaceLeaf | null,
    /** Reopens a preview pinned earlier, where it was left. */
    pinned?: PinnedNotePreview,
  ) {
    this.app = app;
    this.originalNotePath = notePath; // Store the original path
    
    // Extract header from notePath if present
    const hashIndex = notePath.indexOf('#');
    if (hashIndex !== -1) {
      this.notePath = notePath.substring(0, hashIndex);
      this.headerToScrollTo = notePath.substring(hashIndex + 1) || null;
    } else {
      this.notePath = notePath;
      this.headerToScrollTo = null;
    }
    
    this.originatingPin = originatingPin;
    this.manager = manager;
    this.preferredActiveLeaf = preferredActiveLeaf ?? null;
    this.parentComponent = new Component();
    
    // Check if we already have a window for this pin
    const windowKey = this.originatingPin ? `${this.originalNotePath}::${this.originatingPin.id}` : this.originalNotePath;
    const existingWindow = NotePreviewWindow.openWindows.get(windowKey);
    if (existingWindow) {
      console.warn('[NotePreviewWindow] Window already exists for key:', windowKey, 'Cleaning up old window');
      existingWindow._forceHide();
    }
    
    this.savedViewState = pinned?.view ?? null;
    this.render();
    if (this.element && pinned) {
      this.placement?.restore(pinned);
      this.isPinned = true;
      this.updatePinButtonState();
    } else if (this.element && initialPos) {
      this.setPosition(initialPos.x, initialPos.y);
    }
    
    // Register this window before opening the leaf to prevent race conditions
    NotePreviewWindow.openWindows.set(windowKey, this);
    
    this.openNoteInLeaf().catch(err => {
      console.error('[NotePreviewWindow] Error opening note in leaf:', err);
      this._forceHide();
    });
    
    this.parentComponent.load();
  }

  private render(): void {
    // Wrap in .atlas-vtt-plugin so SCSS scoped under that selector applies
    this.mountRootEl = this.resolveMountRoot();
    this.wrapperEl = resolvePreviewLayer(this.mountRootEl).createDiv({ cls: 'atlas-vtt-plugin atlas-vtt-root' });
    this.element = this.wrapperEl.createDiv({ cls: 'atlas-note-preview-window' });
    this.element.toggleClass('atlas-note-preview-window--sheet', this.sheet);
    this.element.setAttribute('tabindex', '-1'); // Make the main window programmatically focusable
    const placement = new PreviewWindowPlacement(this.element, this.mountRootEl);
    this.placement = placement;
    this.parentComponent.register(() => placement.destroy());

    const header = this.element.createDiv({ cls: 'atlas-note-preview-header' });
    this.titleElement = header.createSpan({ cls: 'atlas-note-preview-title', text: t('preview.loading') });
    const controlsDiv = header.createDiv({ cls: 'atlas-note-preview-controls' });
    const element = this.element;
    const reach: PreviewWindowReach = {
      reach: () => previewReach(controlsDiv.getBoundingClientRect(), header.getBoundingClientRect()),
      frame: () => viewFrame(element),
    };
    if (!this.sheet) header.addEventListener('pointerdown', (e) => this.onDragStart(e, reach));
    this.pinButton = createPinButton(controlsDiv, 'atlas-note-preview-pin-btn', () => this.togglePin());
    
    // Open File Button
    const openFileBtn = controlsDiv.createEl('button', { cls: 'atlas-note-preview-open-btn' });
    setIcon(openFileBtn, 'file-text');
    openFileBtn.setAttribute('aria-label', t('preview.openFile'));
    openFileBtn.onclick = () => this.openFile();
    
    // Close Button
    const closeBtn = controlsDiv.createEl('button', { cls: 'atlas-note-preview-close-btn' });
    setIcon(closeBtn, 'x');
    closeBtn.setAttribute('aria-label', t('preview.close'));
    closeBtn.onclick = () => this.close();

    // Content area for the leaf
    const contentArea = this.element.createDiv({ cls: 'atlas-note-preview-content' });
    contentArea.id = 'atlas-note-preview-leaf-container';
    this.sectionPreview = new NoteSectionPreview(this.element, () => this.toggleSectionMode(), this.savedViewState !== null);
    this.interceptLinkClicks(contentArea);

    // Scrolling, typing and clicking change where the note is left
    const saveStateSoon = (): void => this.scheduleStateSave();
    contentArea.addEventListener('scroll', saveStateSoon, { capture: true, passive: true });
    contentArea.addEventListener('keyup', saveStateSoon);
    contentArea.addEventListener('mouseup', saveStateSoon);
    // Leaving the window (to switch scenes, for example) saves right away
    this.element.addEventListener('mouseleave', () => this.saveStateNow());

    // When content area is clicked, manage focus intelligently.
    contentArea.addEventListener('mousedown', (e) => {
        const target = e.target as HTMLElement;
        
        // Auto-pin when clicking into the content area (but not on buttons)
        if (!this.isPinned && !target.closest('button')) {
            this.setPinned(true);
        }
        
        if (this.element) {
            const isTargetDirectlyFocusable = target.matches(
                'input, textarea, [contenteditable="true"], button, select, a[href]'
            );
            const isTargetInsideCodeMirror = target.closest('.cm-editor');

            // If the click isn't on something that naturally handles its own focus (like an input or CM editor),
            // and the main preview window isn't already focused, focus the main preview window.
            if (!isTargetDirectlyFocusable && !isTargetInsideCodeMirror && this.element.doc.activeElement !== this.element) {
                this.element.focus({ preventScroll: true });
            }
        }
        // Do NOT stop mousedown propagation here to allow text selection, button clicks etc.
    });

    // Prevent *all* key events from escaping the preview window so that
    // canvas-level hotkeys are never triggered while editing or interacting
    // with the preview. We only call stopPropagation (not preventDefault)
    // so that the underlying editor (CodeMirror etc.) still receives the event.
    const stopKeyPropagation = (e: KeyboardEvent): void => {
        // The Mod key alone runs no hotkey, and whatever shows while it is held (statblock and note
        // previews) must hear it released: a pinned note that kept it left them open for good.
        if (isModKey(e)) return;
        e.stopPropagation();
        
        // Auto-pin when user starts typing (but not for modifier keys, arrows, etc.)
        if (!this.isPinned && e.type === 'keydown') {
            const isTypingKey = e.key.length === 1 || // Single character keys
                               e.key === 'Enter' || 
                               e.key === 'Backspace' || 
                               e.key === 'Delete' ||
                               e.key === 'Tab';
            
            const isModifierHeld = e.metaKey || e.ctrlKey || e.altKey;
            
            if (isTypingKey && !isModifierHeld) {
                this.setPinned(true);
            }
        }
    };

    this.element.addEventListener('keydown', stopKeyPropagation);
    this.element.addEventListener('keyup', stopKeyPropagation);
    this.element.addEventListener('keypress', stopKeyPropagation);

    scrollOnCtrlWheel(this.element);
    if (this.sheet) animatePanelIn(this.element);
    else this.createResizeHandles();

  }

  private resolveMountRoot(): HTMLElement {
    const preferredLeafContainer = this.preferredActiveLeaf?.view?.containerEl;
    const preferredLeafRoot =
      preferredLeafContainer?.closest('.workspace-leaf') as HTMLElement | null ??
      preferredLeafContainer ??
      null;

    return preferredLeafRoot ?? activeDocument.body;
  }

  private createResizeHandles(): void {
    if (!this.element) return;
    const handleTypes = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
    handleTypes.forEach(type => {
      const handle = this.element!.createDiv({ cls: `atlas-note-preview-resize-handle atlas-note-preview-resize-handle-${type}` });
      handle.addEventListener('pointerdown', (e) => this.onResizeStart(e, handle, type));
    });
  }

  private async openNoteInLeaf(): Promise<void> {
    const generation = ++this.loadGeneration;
    const file = this.app.vault.getAbstractFileByPath(this.notePath);
    if (!(file instanceof TFile)) {
      if (this.titleElement) this.titleElement.setText(t('preview.notFound'));
      console.error(`[NotePreviewWindow] File not found: ${this.notePath}`);
      return;
    }

    if (this.titleElement) {
      const header = this.headerToScrollTo;
      // A link that is the heading's own text keeps a # it holds; one that names sections shows them.
      const displayTitle = header
        ? `${file.basename} > ${linkedHeading(this.app, file, header)?.text === header ? header : headingTitle(header)}`
        : file.basename || t('preview.loading');
      this.titleElement.setText(displayTitle);
    }

    const contentContainer = this.element?.querySelector('#atlas-note-preview-leaf-container') as HTMLElement | null;
    if (!contentContainer) {
      console.error("[NotePreviewWindow] Content container not found in rendered element.");
      return;
    }

    const isCurrent = (): boolean => generation === this.loadGeneration && this.element !== null;
    // Only a heading link waits on the section read: a whole note must start opening in this tick.
    const header = this.headerToScrollTo;
    if (header !== null && await this.sectionPreview?.tryRender(this.app, file, header, contentContainer, isCurrent)) return;

    await this.openWholeNote(file, contentContainer, generation);
  }

  private toggleSectionMode(): void {
    const showingWholeNote = this.sectionPreview?.toggle() ?? false;
    this.savedViewState = null;
    const { leaf, usesPopover } = this;
    this.leaf = null;
    this.usesPopover = false;
    this.closeLeaf(leaf, usesPopover);
    if (!showingWholeNote && this.isPinned) this.saveStateNow();
    runInBackground(this.openNoteInLeaf(), `Switching preview mode for ${this.originalNotePath}`);
  }

  private async openWholeNote(file: TFile, contentContainer: HTMLElement, generation: number): Promise<void> {
    const ws = this.app.workspace;
    // Temporarily suppress setActiveLeaf during leaf creation + file opening so Obsidian
    // never flashes the note view behind the atlas canvas.
    let restoreActiveLeaf: () => void = () => {};

    if (typeof ws.getLeafPopover === 'function' && typeof ws.openPopover === 'function') {
      try {
        const currentActiveLeaf = this.preferredActiveLeaf ?? getActiveWorkspaceLeaf(this.app.workspace);
        restoreActiveLeaf = suppressActiveLeaf(ws);
        const popoverLeaf = ws.getLeafPopover() ?? null;

        if (popoverLeaf) {
          await popoverLeaf.openFile(file, toOpenViewState(this.savedViewState));
          restoreActiveLeaf();
          if (generation !== this.loadGeneration || !this.element) {
            this.closeLeaf(popoverLeaf, false);
            return;
          }
          this.leaf = popoverLeaf;
          contentContainer.empty();
          contentContainer.classList.remove('atlas-note-preview-content--scrollable');
          ws.openPopover(popoverLeaf, contentContainer, { focus: false });
          this.positionMountedNote();
          this.usesPopover = true;
          if (currentActiveLeaf) this.app.workspace.setActiveLeaf(currentActiveLeaf, { focus: false });
          return;
        }
        restoreActiveLeaf();
      } catch (err) {
        restoreActiveLeaf();
        console.error('[NotePreviewWindow] openPopover strategy failed – falling back.', err);
      }
    }

    // Strategy 2: a leaf of its own, out of the workspace, for full editing.
    const leaf = await this.openLeafOfItsOwn(file);
    if (generation !== this.loadGeneration || !this.element) {
      this.closeLeaf(leaf, false);
      return;
    }
    this.leaf = leaf;
    if (this.leaf?.view) {
      contentContainer.empty();
      contentContainer.classList.add('atlas-note-preview-content--scrollable');
      contentContainer.appendChild(this.leaf.view.containerEl);
      this.leaf.view.containerEl.classList.add('atlas-embedded-leaf-view');
      this.positionMountedNote();
    }

    if (!this.leaf && contentContainer) {
      await this.renderMarkdownPreview(file, contentContainer);
    }
  }

  /**
   * The note in a leaf out of the workspace. A workspace that can make no such leaf closes a
   * desktop preview, as ever; a sheet shows the note rendered instead, to be read and opened from.
   */
  private async openLeafOfItsOwn(file: TFile): Promise<WorkspaceLeaf | null> {
    try {
      return await openDetachedNoteLeaf(this.app, file, {
        keepActive: this.preferredActiveLeaf,
        openState: toOpenViewState(this.savedViewState),
      });
    } catch (error) {
      if (!this.sheet) throw error;
      console.error('[NotePreviewWindow] No leaf for the note; showing it rendered.', error);
      return null;
    }
  }

  /**
   * Once the note has rendered: a reopened note returns to the scroll it was
   * left at, a new one scrolls to the heading its link points to.
   */
  private positionMountedNote(): void {
    const saved = this.savedViewState;
    const mountedLeaf = this.leaf;
    if (mountedLeaf?.view) NoteTabViews.forApp(this.app)?.follow(mountedLeaf.view);
    if (!mountedLeaf || (!saved && !this.headerToScrollTo)) return;
    window.requestAnimationFrame(() => {
      if (this.leaf !== mountedLeaf || !mountedLeaf.view) return;
      this.waitForViewReady().then(() => {
        if (this.leaf !== mountedLeaf) return;
        const view = this.leaf?.view;
        if (!view) return;
        if (saved) {
          applyNoteScroll(view, saved);
          this.savedViewState = null;
        } else if (this.headerToScrollTo) {
          this.scrollToHeader(this.headerToScrollTo);
        }
      }).catch(err => {
        console.error('[NotePreviewWindow] Error waiting for view ready:', err);
      });
    });
  }

  private async renderMarkdownPreview(file: TFile, contentContainer: HTMLElement): Promise<void> {
    contentContainer.empty();
    contentContainer.classList.add('atlas-note-preview-content--scrollable');

    await MarkdownRenderer.render(
      this.app,
      await this.app.vault.read(file),
      contentContainer,
      this.notePath,
      this.parentComponent,
    );

    if (this.headerToScrollTo) {
      window.requestAnimationFrame(() => {
        this.scrollRenderedMarkdownToHeader(file, contentContainer, this.headerToScrollTo!);
      });
    }
  }

  private scrollRenderedMarkdownToHeader(file: TFile, container: HTMLElement, headerText: string): void {
    const heading = linkedHeading(this.app, file, headerText);
    const targetElement = heading && findRenderedHeading(container, heading);
    if (!targetElement) {
      console.warn('[NotePreviewWindow] Header not found in rendered markdown:', headerText);
      return;
    }

    alignHeading(targetElement, container);
    this.flashHeading(targetElement);
  }

  private flashHeading(element: HTMLElement): void {
    element.classList.add('atlas-highlighted-header');
    window.setTimeout(() => element.classList.remove('atlas-highlighted-header'), HEADING_FLASH_DURATION_MS);
  }

  private interceptLinkClicks(container: HTMLElement): void {
    // Track processed links to avoid infinite loops
    const processedLinks = new WeakSet<HTMLElement>();
    
    const processLink = (link: HTMLElement): void => {
      // Skip if already processed
      if (processedLinks.has(link)) return;
      processedLinks.add(link);
      
      // Add our custom click handler
      link.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        
        const href = link.getAttribute('href');
        if (href) {
          // Beside the map, never over it: a tab of its own, or the pane Obsidian's modifiers ask for
          const pane = Keymap.isModEvent(e) || 'tab';
          runInBackground(this.app.workspace.openLinkText(href, '', pane), `Opening link ${href}`, t('preview.openLinkFailed'));
        }
      });
    };
    
    // Use a MutationObserver to catch dynamically loaded content
    const observer = new MutationObserver((mutations) => {
      // Process only added nodes to avoid infinite loops
      mutations.forEach(mutation => {
        mutation.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            const element = node as HTMLElement;
            // Check if the added node is a link
            if (element.matches && element.matches('a.internal-link')) {
              processLink(element);
            }
            // Check for links within the added node
            const links = element.querySelectorAll?.('a.internal-link');
            links?.forEach(link => processLink(link as HTMLElement));
          }
        });
      });
    });
    
    // Start observing
    observer.observe(container, {
      childList: true,
      subtree: true
    });
    
    // Initial scan for links
    const links = container.querySelectorAll('a.internal-link');
    links.forEach((link) => processLink(link as HTMLElement));
    
    // Clean up observer when window is destroyed
    this.parentComponent.register(() => observer.disconnect());
  }

  /** Opens the preview next to the pointer, given in window coordinates. */
  setPosition(x: number, y: number): void {
    this.placement?.placeNearPointer(x, y);
  }

  private onDragStart(e: PointerEvent, reach: PreviewWindowReach): void {
    if (!this.element) return;
    this.stopDrag = startPreviewWindowDrag(this.element, e, reach, () => {
      this.stopDrag = null;
      this.placement?.recordMove();
      this.saveStateNow();
    });
  }

  /** Resizes from a press on one of the eight handles, by a mouse, a finger or a pen, until the pointer is let go or lost. */
  private onResizeStart(e: PointerEvent, handle: HTMLElement, handleType: string): void {
    e.stopPropagation(); // Prevent triggering drag-to-move
    if (!this.element || this.isResizing) return;

    this.isResizing = true;
    this.currentResizeHandle = handleType;
    this.resizeStartX = e.clientX;
    this.resizeStartY = e.clientY;
    this.resizeStartWidth = this.element.offsetWidth;
    this.resizeStartHeight = this.element.offsetHeight;
    this.resizeStartLeft = this.element.offsetLeft;
    this.resizeStartTop = this.element.offsetTop;

    // Prevent text selection during resize
    this.element.doc.body.addClass('atlas-no-select');
    // Cursor is set by individual handle's CSS

    this.resizePointer = followPointer(handle, e, { move: this.onResizeMove, end: this.onResizeEnd });
    this.resizePointer.capture();
  }

  private onResizeMove = (e: PointerEvent): void => {
    if (!this.isResizing || !this.element || !this.currentResizeHandle) return;

    const dx = e.clientX - this.resizeStartX;
    const dy = e.clientY - this.resizeStartY;

    let newWidth = this.resizeStartWidth;
    let newHeight = this.resizeStartHeight;
    let newLeft = this.resizeStartLeft;
    let newTop = this.resizeStartTop;

    // Adjust dimensions and positions based on the handle being dragged
    if (this.currentResizeHandle.includes('e')) {
      newWidth = this.resizeStartWidth + dx;
    }
    if (this.currentResizeHandle.includes('w')) {
      newWidth = this.resizeStartWidth - dx;
      newLeft = this.resizeStartLeft + dx;
    }
    if (this.currentResizeHandle.includes('s')) {
      newHeight = this.resizeStartHeight + dy;
    }
    if (this.currentResizeHandle.includes('n')) {
      newHeight = this.resizeStartHeight - dy;
      newTop = this.resizeStartTop + dy;
    }

    // Get min/max dimensions
    const computedStyle = getComputedStyle(this.element);
    const minWidth = parseInt(computedStyle.minWidth, 10) || 150;
    const maxWidth = parseInt(computedStyle.maxWidth, 10) || visibleViewport(window).right;
    // Use a reasonable minHeight, could also be from CSS if defined for the element directly
    const minHeight = parseInt(computedStyle.minHeight, 10) || 100; 
    const maxHeight = parseInt(computedStyle.maxHeight, 10) || visibleViewport(window).bottom;

    // Store pre-clamp dimensions to check if clamping occurred
    const originalNewWidth = newWidth;
    const originalNewHeight = newHeight;

    // Clamp dimensions
    newWidth = Math.max(minWidth, Math.min(newWidth, maxWidth));
    newHeight = Math.max(minHeight, Math.min(newHeight, maxHeight));

    // Adjust position if dimensions were clamped on the 'moving' side
    if (newWidth !== originalNewWidth) {
      if (this.currentResizeHandle.includes('w')) {
        newLeft = this.resizeStartLeft + (this.resizeStartWidth - newWidth);
      }
    }
    if (newHeight !== originalNewHeight) {
      if (this.currentResizeHandle.includes('n')) {
        newTop = this.resizeStartTop + (this.resizeStartHeight - newHeight);
      }
    }
    
    this.element.style.width = `${newWidth}px`;
    this.element.style.height = `${newHeight}px`;
    this.element.style.left = `${newLeft}px`;
    this.element.style.top = `${newTop}px`;
  }

  private onResizeEnd = (): void => {
    if (!this.isResizing) return;
    this.isResizing = false;
    this.resizePointer?.stop();
    this.resizePointer = null;

    this.element?.doc.body.removeClass('atlas-no-select');

    this.placement?.recordCurrent();
    this.saveStateNow();
  }

  private togglePin(): void {
    this.setPinned(!this.isPinned);
  }

  private setPinned(pinned: boolean): void {
    this.isPinned = pinned;
    if (pinned) this.recordPinnedLayout();
    else this.placement?.clear();
    this.updatePinButtonState();
    this.manager.handlePreviewStateChanged(this);
  }

  /**
   * The place and size the map saves with a pinned preview are a window's. A sheet has neither:
   * it keeps what a desktop saved, and a note first pinned as a sheet takes a window's first place.
   */
  private recordPinnedLayout(): void {
    if (!this.sheet) this.placement?.recordCurrent();
    else if (this.placement && !this.placement.getLayout()) this.placement.restore(FIRST_WINDOW_LAYOUT);
  }

  private scheduleStateSave(): void {
    if (!this.isPinned) return;
    this.cancelStateSave();
    this.stateSaveTimer = window.setTimeout(() => this.saveStateNow(), STATE_SAVE_DELAY_MS);
  }

  /** Saves a pinned preview's layout and note state with the map. */
  public saveStateNow(): void {
    this.cancelStateSave();
    if (this.isPinned) this.manager.handlePreviewStateChanged(this);
  }

  private cancelStateSave(): void {
    if (this.stateSaveTimer === null) return;
    window.clearTimeout(this.stateSaveTimer);
    this.stateSaveTimer = null;
  }

  /** The saved state until a reopened note has taken it over, then the live one. */
  private getNoteViewState(): NoteViewState | null {
    if (this.savedViewState) return this.savedViewState;
    const view = this.leaf?.view;
    return view ? readNoteViewState(view) : null;
  }

  /** What the map saves for this preview, or null while it is not pinned. */
  public toPinnedNotePreview(): PinnedNotePreview | null {
    const layout = this.placement?.getLayout();
    if (!this.isPinned || !layout || !this.originatingPin) return null;
    const view = this.getNoteViewState();
    return {
      anchorId: this.originatingPin.id,
      notePath: this.originalNotePath,
      ...layout,
      ...(view ? { view } : {}),
    };
  }
  
  private updatePinButtonState(): void {
    if (this.pinButton) showPinState(this.pinButton, this.isPinned);
  }
  hide(force?: boolean): void {
    if (!force && this.isPinned) return;
    this._forceHide();
  }

  /** Closed by the user: unlike `hide`, the map forgets the preview too. */
  private close(): void {
    if (this.element) this.manager.handlePreviewDismissed(this);
    this._forceHide();
  }
  private _forceHide(): void {
    this.loadGeneration++;
    this.cancelStateSave();
    this.sectionPreview?.unload();
    const { leaf, usesPopover } = this;
    const leaving = this.element !== null && this.wrapperEl !== null;
    if (this.element) {
      this.stopDrag?.();
      this.stopDrag = null;
      // A resize still under way ends with its window
      if (this.isResizing) {
        this.isResizing = false;
        this.resizePointer?.stop();
        this.resizePointer = null;
        this.element.doc.body.removeClass('atlas-no-select');
      }
      // Remove the wrapper (which contains the element) from the DOM; a sheet leaves as panels do
      const wrapper = this.wrapperEl;
      this.wrapperEl = null;
      if (this.sheet && wrapper) {
        animatePanelOutAndRemove(this.element, () => {
          wrapper.remove();
          this.closeLeaf(leaf, usesPopover);
        });
      } else {
        (wrapper ?? this.element).remove();
      }
      this.manager.handlePreviewClosed(this);
      this.element = null;
      // Use the same key format when removing (with original path including header)
      const windowKey = this.originatingPin ? `${this.originalNotePath}::${this.originatingPin.id}` : this.originalNotePath;
      NotePreviewWindow.openWindows.delete(windowKey);
      this.parentComponent.unload();
    }
    // A sheet still fading out keeps its note until it is gone
    if (!(this.sheet && leaving)) this.closeLeaf(leaf, usesPopover);
    this.leaf = null;
    this.usesPopover = false;
  }

  private closeLeaf(leaf: WorkspaceLeaf | null, usesPopover: boolean): void {
    if (!leaf) return;
    if (leaf.view) NoteTabViews.forApp(this.app)?.letGo(leaf.view);
    try {
      if (!usesPopover && leaf.view?.containerEl?.parentElement) leaf.view.containerEl.remove();
      leaf.detach();
    } catch (err) {
      console.warn('[NotePreviewWindow] Error detaching leaf:', err);
    }
  }
  static closePreview(notePath: string, forceClosePinned: boolean = false): void {
    // Look for any windows with this note path
    for (const [, windowInstance] of NotePreviewWindow.openWindows.entries()) {
      if (windowInstance.notePath === notePath) {
        if (forceClosePinned) {
          windowInstance._forceHide();
        } else {
          windowInstance.hide();
        }
      }
    }
  }
  static closeAllPreviews(): void {
    NotePreviewWindow.openWindows.forEach((instance) => {
      instance.hide();
    });
  }
  public getIsPinned(): boolean {
    return this.isPinned;
  }
  
  /**
   * Opens the note in a tab of its own beside the map, as a click on its pin does. A pinned
   * preview stays as it was left; a hover preview makes way for the note.
   */
  private openFile(): void {
    if (!(this.app.vault.getAbstractFileByPath(this.notePath) instanceof TFile)) {
      console.error(`[NotePreviewWindow] Cannot open file: ${this.notePath}`);
      return;
    }
    runInBackground(openPinNote(this.app, this.originalNotePath, true), `Opening ${this.originalNotePath}`, t('loot.openFailed'));
    this.hide();
  }

  private async waitForViewReady(): Promise<void> {
    if (!this.leaf?.view) {
      console.warn('[NotePreviewWindow] No leaf view in waitForViewReady');
      return;
    }
    
    // Wait for the view to have content
    return new Promise((resolve) => {
      let attempts = 0;
      const maxAttempts = 50; // 5 seconds max
      
      const checkReady = (): void => {
        attempts++;
        
        if (!this.leaf?.view) {
          console.warn('[NotePreviewWindow] Leaf view disappeared during wait');
          resolve();
          return;
        }
        
        // Check if the view has rendered content
        const view = this.leaf.view;
        const contentLength1 = view instanceof ItemView ? view.contentEl.textContent?.length || 0 : 0;
        const contentLength2 = view.containerEl?.querySelector('.markdown-preview-view')?.textContent?.length || 0;
        const contentLength3 = view.containerEl?.querySelector('.cm-content')?.textContent?.length || 0;
        
        const hasContent = contentLength1 > 0 || contentLength2 > 0 || contentLength3 > 0;
        
        if (hasContent || attempts >= maxAttempts) {
          resolve();
        } else {
          window.setTimeout(checkReady, 100);
        }
      };
      
      checkReady();
    });
  }
  
  /**
   * Scrolls the note to its heading. The editor and reading view only draw the
   * lines near the screen, so the view first scrolls to the heading's line
   * from the metadata cache, then aligns the drawn heading until it holds still.
   */
  private scrollToHeader(headerText: string): void {
    const view = this.leaf?.view;
    if (!(view instanceof MarkdownView) || !view.file) return;
    const linked = linkedHeading(this.app, view.file, headerText);
    if (linked === null) {
      console.warn('[NotePreviewWindow] Heading not found in note:', headerText);
      return;
    }

    const viewContent = view.containerEl;
    // Only the shown mode counts: the view keeps the other one in the DOM, hidden.
    const findHeading = view.getMode() === 'preview'
      ? (): HTMLElement | null => findRenderedHeading(view.previewMode.containerEl, linked, (element) => view.previewMode.renderer?.getSectionInfo(element)?.lineStart ?? null)
      : (): HTMLElement | null => findEditorHeading(viewContent, linked.line);
    viewContent.classList.add(PENDING_SCROLL_CLASS);
    const stop = holdHeadingInView(
      {
        container: viewContent,
        findHeading,
        scrollToLine: () => view.currentMode.applyScroll(linked.line),
        scrollOnceDrawn: () => view.setEphemeralState({ line: linked.line }),
      },
      (heading) => {
        viewContent.classList.remove(PENDING_SCROLL_CLASS);
        if (heading) this.flashHeading(heading);
      },
    );
    this.parentComponent.register(stop);
  }
}

/**
 * The layer of the map's UI that holds its previews (`UIOverlay`): above the
 * toolbar, scene tabs and widgets, below overlays such as the DM screen.
 */
function resolvePreviewLayer(mountRoot: HTMLElement): HTMLElement {
  return mountRoot.querySelector<HTMLElement>(`.${NOTE_PREVIEW_LAYER_CLASS}`) ?? mountRoot;
}
