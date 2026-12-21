import { vi } from 'vitest';
import { View, WorkspaceLeaf } from 'obsidian';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/** Obsidian's empty view, which a leaf holds until it is given another. */
class EmptyView extends View {
  getViewType(): string {
    return 'empty';
  }
}

interface Ref {
  name: string;
  callback: (...args: unknown[]) => unknown;
  e: { offref: (ref: Ref) => void };
}

/** A leaf with the root it lies in and the time it was last active, as Obsidian's leaves keep them. */
export interface WindowLeaf extends WorkspaceLeaf {
  root: string;
  activeTime: number;
  setViewState: (state: { type: string; state?: unknown }) => Promise<void>;
}

export interface Windows {
  app: ReturnType<typeof createInMemoryApp>['app'];
  /** A leaf of the main window, made active. */
  mainLeaf: () => WindowLeaf;
  /** A popout with one leaf, as `Workspace.openPopoutLeaf` makes one, and its window. */
  popoutLeaf: () => { leaf: WindowLeaf; win: Window };
  /** The window takes the system's focus: what Electron does when it shows a popout, or the GM clicks it. */
  focus: (win: Window) => void;
  activeLeaf: () => WindowLeaf | null;
}

/**
 * Obsidian's workspace as far as which window and leaf are active, as its `app.js` (1.15) has it:
 * - the popout's maker (`AN`) listens for the window's `focus` and makes it `activeWindow` and `activeDocument`;
 * - a workspace window (`bs`) listens for `focus` too, and 100 ms later (`Jh.onFocus`) makes its most recent leaf active;
 * - the main window's `focus` makes it the active window again (`Workspace`'s constructor);
 * - `setActiveLeaf` changes the active leaf and tells `active-leaf-change`; it never moves the active window.
 * Views are made as `setViewState` makes them: in the leaf's window, then opened.
 */
export function obsidianWindows(views: Record<string, new (leaf: WorkspaceLeaf) => View>): Windows {
  const { app } = createInMemoryApp();
  const refs: Ref[] = [];
  const leaves: WindowLeaf[] = [];
  let active: WindowLeaf | null = null;
  let clock = 0;
  const workspace = app.workspace as Record<string, unknown>;
  const leafOf = (root: string, doc: Document): WindowLeaf => {
    const leaf = Object.assign(new WorkspaceLeaf(), { app, root, activeTime: 0, parent: {} }) as WindowLeaf;
    // Every leaf has a view, an empty one until it is given another.
    leaf.view = new EmptyView(leaf);
    doc.body.append((leaf.view as View).containerEl);
    leaf.setViewState = async ({ type }) => {
      const View = views[type]!;
      const view = new View(leaf);
      (leaf.view as View).containerEl.replaceWith(view.containerEl);
      leaf.view = view;
      await (view as unknown as { onOpen?: () => Promise<void> }).onOpen?.();
    };
    leaves.push(leaf);
    return leaf;
  };
  const setActiveLeaf = (leaf: WindowLeaf): void => {
    if (active === leaf) return;
    active = leaf;
    leaf.activeTime = ++clock;
    for (const ref of [...refs]) if (ref.name === 'active-leaf-change') ref.callback(leaf);
  };
  Object.assign(workspace, {
    rootSplit: 'main',
    on: (name: string, callback: Ref['callback']): Ref => {
      const ref: Ref = { name, callback, e: { offref: (gone) => refs.remove(gone) } };
      refs.push(ref);
      return ref;
    },
    offref: (ref: Ref) => refs.remove(ref),
    setActiveLeaf: vi.fn((leaf: WindowLeaf) => setActiveLeaf(leaf)),
    getActiveViewOfType: (type: new (...args: never[]) => View) => (active?.view instanceof type ? active.view : null),
    getMostRecentLeaf: (root = 'main') => leaves.filter((leaf) => leaf.root === root).sort((a, b) => b.activeTime - a.activeTime)[0] ?? null,
    getLeavesOfType: (type: string) => leaves.filter((leaf) => (leaf.view as View | null)?.getViewType() === type),
    openPopoutLeaf: () => windows.popoutLeaf().leaf,
    requestSaveLayout: vi.fn(),
  });
  window.addEventListener('focus', () => {
    activeWindow = window;
    activeDocument = document;
  });
  const windows: Windows = {
    app,
    mainLeaf: () => {
      const leaf = leafOf('main', document);
      setActiveLeaf(leaf);
      return leaf;
    },
    popoutLeaf: () => {
      const frame = document.body.createEl('iframe');
      const win = frame.contentWindow!;
      // Obsidian gives every window of its own the DOM helpers the main one has.
      const scope = win as unknown as Record<string, { prototype: object }>;
      for (const type of ['Node', 'Element', 'HTMLElement', 'Document']) {
        const own = scope[type]!.prototype;
        const main = (globalThis as unknown as Record<string, { prototype: object }>)[type]!.prototype;
        for (const name of Object.getOwnPropertyNames(main)) {
          if (!(name in own)) Object.defineProperty(own, name, Object.getOwnPropertyDescriptor(main, name)!);
        }
      }
      const leaf = leafOf(`popout ${leaves.length}`, win.document);
      win.addEventListener('focus', () => {
        activeWindow = win;
        activeDocument = win.document;
      });
      win.addEventListener('focus', () => { window.setTimeout(() => setActiveLeaf(leaf), 100); });
      return { leaf, win };
    },
    focus: (win) => { win.dispatchEvent(new FocusEvent('focus')); },
    activeLeaf: () => active,
  };
  return windows;
}
