// @vitest-environment jsdom
import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { MarkdownRenderer, MarkdownView, TFile, WorkspaceLeaf } from 'obsidian';
import type { PinnedNotePreview } from '../../src/app/stores/pinnedNotePreviewSlice';
import { NotePreviewWindow } from '../../src/app/services/NotePreviewWindow';
import { readPinNote } from '../../src/app/online/gm/pins/foundNotes';

const NOTE_PATH = 'atlas-vtt/notes/Tavern.md';
const NOTE_CONTENT = [
  '# Intro',
  'GM secret intro.',
  '',
  '## Cellar',
  'Damp barrels and rats.',
  '### Secret Alcove',
  'A hidden lever behind the cask.',
  '',
  '## Empty Room',
  '## Upstairs',
  'Locked guest rooms.',
].join('\n');

const REPEATED_PATH = 'atlas-vtt/notes/Chapter.md';
const REPEATED_CONTENT = '# Inn\nInn text\n## Overview\nInn overview\n# Stag\n## Overview\nStag overview\n## Overview\nStag again\n';

/** Builds the metadata cache headings list from markdown text, matching Obsidian's offsets. */
function cacheOf(text: string): {
  headings: Array<{
    heading: string;
    level: number;
    position: { start: { line: number; col: number; offset: number }; end: { line: number; col: number; offset: number } };
  }>;
} {
  let offset = 0;
  const headings = text.split('\n').flatMap((line, index) => {
    const start = offset;
    offset += line.length + 1;
    const match = /^(#+) (.*)$/.exec(line);
    if (!match) return [];
    return [{
      heading: match[2]!,
      level: match[1]!.length,
      position: {
        start: { line: index, col: 0, offset: start },
        end: { line: index, col: line.length, offset: start + line.length },
      },
    }];
  });
  return { headings };
}

interface SectionHarness {
  app: {
    vault: { read: Mock; cachedRead: Mock; getAbstractFileByPath: Mock };
    metadataCache: { getFileCache: Mock; getFirstLinkpathDest: Mock };
    workspace: {
      getActiveViewOfType: Mock;
      getLeaf: Mock;
      setActiveLeaf: Mock;
      openLinkText: Mock;
      getLeafPopover?: Mock;
      openPopover?: Mock;
    };
  };
  atlasLeaf: WorkspaceLeaf;
  leaves: WorkspaceLeaf[];
  manager: {
    handlePreviewClosed: Mock;
    handlePreviewStateChanged: Mock;
    handlePreviewDismissed: Mock;
  };
}

function createLeaf(leaves: WorkspaceLeaf[], content: string): WorkspaceLeaf {
  const leaf = new WorkspaceLeaf();
  const view = new MarkdownView(leaf);
  view.file = new TFile(NOTE_PATH);
  view.contentEl.setText(content);
  view.containerEl.setText(content);
  leaf.view = view;
  Object.assign(leaf, {
    openFile: vi.fn(async () => undefined),
    detach: vi.fn(),
  });
  leaves.push(leaf);
  return leaf;
}

function createHarness(
  files: Record<string, string> = { [NOTE_PATH]: NOTE_CONTENT, [REPEATED_PATH]: REPEATED_CONTENT },
  options: { popover?: boolean } = {},
): SectionHarness {
  const atlasLeafRoot = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
  const atlasLeaf = new WorkspaceLeaf();
  atlasLeaf.view = { containerEl: atlasLeafRoot.createDiv({ cls: 'view-content' }) };

  const leaves: WorkspaceLeaf[] = [];
  const fileMap = new Map(Object.keys(files).map((path) => [path, new TFile(path)]));

  const workspace: SectionHarness['app']['workspace'] = {
    getActiveViewOfType: vi.fn(() => null),
    getLeaf: vi.fn(() => createLeaf(leaves, files[NOTE_PATH] ?? '')),
    setActiveLeaf: vi.fn(),
    openLinkText: vi.fn(async () => undefined),
  };

  if (options.popover) {
    workspace.getLeafPopover = vi.fn(() => createLeaf(leaves, files[NOTE_PATH] ?? ''));
    workspace.openPopover = vi.fn((leaf: WorkspaceLeaf, host: HTMLElement) => {
      host.appendChild(leaf.view.containerEl);
    });
  }

  const app: SectionHarness['app'] = {
    vault: {
      read: vi.fn(async (file: TFile) => files[file.path] ?? ''),
      cachedRead: vi.fn(async (file: TFile) => files[file.path] ?? ''),
      getAbstractFileByPath: vi.fn((path: string) => fileMap.get(path) ?? null),
    },
    metadataCache: {
      getFileCache: vi.fn((file: TFile) => {
        const text = files[file.path];
        return text === undefined ? null : cacheOf(text);
      }),
      getFirstLinkpathDest: vi.fn((linkpath: string) => fileMap.get(linkpath) ?? null),
    },
    workspace,
  };

  const manager = {
    handlePreviewClosed: vi.fn(),
    handlePreviewStateChanged: vi.fn(),
    handlePreviewDismissed: vi.fn(),
  };

  return { app, atlasLeaf, leaves, manager };
}

function openPreview(harness: SectionHarness, notePath: string, pinned?: PinnedNotePreview): NotePreviewWindow {
  return new NotePreviewWindow(
    harness.app as never,
    notePath,
    { id: 'pin-1', notePath } as never,
    harness.manager as never,
    { x: 120, y: 80 },
    harness.atlasLeaf,
    pinned,
  );
}

describe('NotePreviewWindow heading section previews', () => {
  let renderSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    renderSpy = vi.spyOn(MarkdownRenderer, 'render');
  });

  afterEach(() => {
    NotePreviewWindow.openWindows.forEach((open) => open.hide(true));
    renderSpy.mockRestore();
    document.body.empty();
  });

  it('shows only the linked section matching what players receive, without opening a whole-note leaf', async () => {
    const harness = createHarness();
    const link = `${NOTE_PATH}#Cellar`;
    const playerReading = await readPinNote(harness.app as never, link, 'map.atlasmap');
    const preview = openPreview(harness, link);

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1);
    });

    const renderedMarkdown = renderSpy.mock.calls[0]?.[1];
    expect(renderedMarkdown).toBe(playerReading?.body);
    expect(renderedMarkdown).toContain('Damp barrels and rats.');
    expect(renderedMarkdown).toContain('### Secret Alcove');
    expect(renderedMarkdown).not.toContain('GM secret intro.');
    expect(renderedMarkdown).not.toContain('Locked guest rooms.');
    expect(harness.app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(preview.element?.querySelector('.atlas-note-preview-content')?.textContent).toContain('Damp barrels and rats.');
    expect(preview.element?.querySelector('.atlas-note-preview-content')?.textContent).not.toContain('GM secret intro.');
  });

  it('resolves repeated and counted heading paths to the exact same section as Atlas Online', async () => {
    const harness = createHarness();
    const link = `${REPEATED_PATH}#Stag#Overview#`;
    const playerReading = await readPinNote(harness.app as never, link, 'map.atlasmap');
    openPreview(harness, link);

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1);
    });

    expect(renderSpy.mock.calls[0]?.[1]).toBe(playerReading?.body);
    expect(renderSpy.mock.calls[0]?.[1]).toBe('Stag again');
  });

  it('shows an empty section rather than leaking the rest of the note', async () => {
    const harness = createHarness();
    openPreview(harness, `${NOTE_PATH}#Empty Room`);

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1);
    });

    expect(renderSpy.mock.calls[0]?.[1]).toBe('');
    expect(harness.app.workspace.getLeaf).not.toHaveBeenCalled();
  });

  it('offers a control to switch to the whole editable note (detached leaf) and back to the section', async () => {
    const harness = createHarness();
    const preview = openPreview(harness, `${NOTE_PATH}#Cellar`);

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1);
    });

    const toggleBtn = preview.element?.querySelector<HTMLButtonElement>('.atlas-note-preview-whole-note-btn');
    expect(toggleBtn).not.toBeNull();
    expect(toggleBtn?.textContent).toBe('Show whole note');

    toggleBtn!.click();

    await waitFor(() => {
      expect(harness.app.workspace.getLeaf).toHaveBeenCalledWith(true);
    });
    expect(harness.leaves).toHaveLength(1);
    expect(preview.element?.contains(harness.leaves[0]!.view.containerEl)).toBe(true);
    expect(toggleBtn?.textContent).toBe('Show section only');

    // Switching back closes the detached leaf and restores the section-only view
    const detach = vi.mocked(harness.leaves[0]!.detach);
    detach.mockClear();
    toggleBtn!.click();

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(2);
    });
    expect(detach).toHaveBeenCalledTimes(1);
    expect(toggleBtn?.textContent).toBe('Show whole note');
    expect(preview.element?.querySelector('.atlas-note-preview-content')?.textContent).not.toContain('GM secret intro.');
  });

  it('switches to the whole note via Obsidian popover helpers when available, and back cleanly', async () => {
    const harness = createHarness(undefined, { popover: true });
    const preview = openPreview(harness, `${NOTE_PATH}#Cellar`);

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1);
    });
    expect(harness.app.workspace.getLeafPopover).not.toHaveBeenCalled();

    const toggleBtn = preview.element?.querySelector<HTMLButtonElement>('.atlas-note-preview-whole-note-btn');
    toggleBtn!.click();

    await waitFor(() => {
      expect(harness.app.workspace.openPopover).toHaveBeenCalledTimes(1);
    });
    expect(preview.element?.contains(harness.leaves[0]!.view.containerEl)).toBe(true);

    toggleBtn!.click();

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(2);
    });
    expect(vi.mocked(harness.leaves[0]!.detach)).toHaveBeenCalledTimes(1);
  });

  it('keeps whole-note links without a subpath opening directly in a leaf with no section toggle', async () => {
    const harness = createHarness();
    const preview = openPreview(harness, NOTE_PATH);

    await waitFor(() => {
      expect(harness.app.workspace.getLeaf).toHaveBeenCalledWith(true);
    });
    expect(renderSpy).not.toHaveBeenCalled();
    expect(preview.element?.querySelector('.atlas-note-preview-whole-note-btn')).toBeNull();
  });

  it('falls back to the whole note when the linked heading does not exist in the note', async () => {
    const harness = createHarness();
    const preview = openPreview(harness, `${NOTE_PATH}#Missing Heading`);

    await waitFor(() => {
      expect(harness.app.workspace.getLeaf).toHaveBeenCalledWith(true);
    });
    expect(renderSpy).not.toHaveBeenCalled();
    expect(preview.element?.querySelector('.atlas-note-preview-whole-note-btn')).toBeNull();
  });

  it('scrolls to the linked heading once switched to whole-note mode', async () => {
    const harness = createHarness();
    const preview = openPreview(harness, `${NOTE_PATH}#Cellar`);

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1);
    });

    preview.element?.querySelector<HTMLButtonElement>('.atlas-note-preview-whole-note-btn')!.click();

    await waitFor(() => {
      expect(harness.leaves).toHaveLength(1);
    });
    const view = harness.leaves[0]!.view as MarkdownView;
    view.setMode('preview');
    const cellar = view.previewMode.containerEl.createEl('h2', { text: 'Cellar' });
    cellar.dataset.heading = 'Cellar';

    await waitFor(() => {
      expect(cellar.classList.contains('atlas-highlighted-header')).toBe(true);
    });
    expect(view.currentMode.getScroll()).toBe(3);
  });

  it('opens internal links inside a rendered section in a tab beside the map', async () => {
    const harness = createHarness();
    const preview = openPreview(harness, `${NOTE_PATH}#Cellar`);

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1);
    });

    const link = preview.element!.querySelector('.atlas-note-preview-section')!.createEl('a', {
      cls: 'internal-link',
      href: 'atlas-vtt/notes/Chapter.md',
    });
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    link.click();

    expect(harness.app.workspace.openLinkText).toHaveBeenCalledWith('atlas-vtt/notes/Chapter.md', '', 'tab');
  });

  it('reopens a pinned section preview in section mode, and one saved in whole-note mode in whole-note mode', async () => {
    const harness = createHarness();
    const link = `${NOTE_PATH}#Cellar`;
    const savedSection: PinnedNotePreview = { anchorId: 'pin-1', notePath: link, left: 40, top: 60, width: 400, height: 300 };
    const sectionPreview = openPreview(harness, link, savedSection);

    await waitFor(() => {
      expect(renderSpy).toHaveBeenCalledTimes(1);
    });
    expect(harness.app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(sectionPreview.toPinnedNotePreview()?.view).toBeUndefined();
    sectionPreview.hide(true);

    const savedWhole: PinnedNotePreview = {
      ...savedSection,
      view: { mode: 'preview', eState: { scroll: 14 } },
    };
    const wholePreview = openPreview(harness, link, savedWhole);

    await waitFor(() => {
      expect(harness.app.workspace.getLeaf).toHaveBeenCalledWith(true);
    });
    expect(wholePreview.element?.querySelector('.atlas-note-preview-whole-note-btn')?.textContent).toBe('Show section only');
  });
});
