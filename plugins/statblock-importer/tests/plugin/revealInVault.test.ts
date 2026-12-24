import { describe, expect, it, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import { revealInVault } from '../../src/plugin/bookPdf';

const PDF = { path: 'Books/Deep Dwellers.pdf' } as TFile;

/** An explorer leaf as Obsidian keeps one: deferred, without its view, until it is revealed or loaded. */
function explorerLeaf(registered: boolean) {
  const revealed: TFile[] = [];
  const leaf = {
    revealed,
    detached: false,
    deferred: true,
    view: {} as Record<string, unknown>,
    async loadIfDeferred(): Promise<void> {
      if (!leaf.deferred) return;
      leaf.deferred = false;
      if (registered) leaf.view = { revealInFolder: (file: TFile) => revealed.push(file) };
    },
    detach: (): void => {
      leaf.detached = true;
    },
  };
  return leaf;
}

/** A workspace whose left sidebar is collapsed: revealing a leaf in it expands it and loads the leaf, as Obsidian does. */
function workspace(open: ReturnType<typeof explorerLeaf> | null, registered = true) {
  const sidebar = { collapsed: true };
  const opened: TFile[] = [];
  const made: ReturnType<typeof explorerLeaf>[] = [];
  const app = {
    vault: { getFileByPath: (path: string) => (path === PDF.path ? PDF : null) },
    workspace: {
      leftSplit: sidebar,
      getLeavesOfType: (type: string) => (type === 'file-explorer' && open ? [open] : []),
      ensureSideLeaf: vi.fn(async () => {
        const leaf = explorerLeaf(registered);
        made.push(leaf);
        return leaf;
      }),
      revealLeaf: async (leaf: ReturnType<typeof explorerLeaf>) => {
        sidebar.collapsed = false;
        await leaf.loadIfDeferred();
      },
      getLeaf: () => ({ openFile: async (file: TFile) => { opened.push(file); } }),
    },
  };
  return { app: app as unknown as App, sidebar, opened, made, ensure: app.workspace.ensureSideLeaf };
}

describe('Show PDF in vault', () => {
  it('expands a collapsed left sidebar and shows the PDF in its explorer, which was not loaded yet, without opening it', async () => {
    const explorer = explorerLeaf(true);
    const { app, sidebar, opened } = workspace(explorer);
    await revealInVault(app, PDF.path);
    expect([sidebar.collapsed, explorer.revealed, opened]).toEqual([false, [PDF], []]);
  });

  it('makes the explorer where the sidebar holds none, and shows the PDF there', async () => {
    const { app, sidebar, opened, made, ensure } = workspace(null);
    await revealInVault(app, PDF.path);
    expect(ensure).toHaveBeenCalledWith('file-explorer', 'left', { reveal: false });
    expect([sidebar.collapsed, made[0]?.revealed, opened]).toEqual([false, [PDF], []]);
  });

  it('opens the PDF only where no explorer can show it, and leaves no empty leaf behind', async () => {
    const { app, opened, made } = workspace(null, false);
    await revealInVault(app, PDF.path);
    expect([opened, made[0]?.detached]).toEqual([[PDF], true]);
  });
});
