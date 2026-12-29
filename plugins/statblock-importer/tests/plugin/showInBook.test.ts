import { App, TFile, type Plugin } from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerShowInBook } from '../../src/plugin/showInBook';
import type { NoteOrigin } from '../../src/store/noteOrigins';

const told = vi.hoisted((): string[] => []);
vi.mock('../../src/ui/notice/notices', () => ({ showNotice: (message: string) => { told.push(message); } }));
beforeEach(() => { told.length = 0; });

const HELD = 'a'.repeat(64);
const parts = [{ page: 4, rect: [10, 20, 200, 300] as const }, { page: 5, rect: [10, 20, 200, 90] as const }];
const ORIGINS: Readonly<Record<string, NoteOrigin>> = {
  'Beasts/Hound.md': { sha256: HELD, parts },
  'Beasts/Lost.md': { sha256: 'b'.repeat(64), parts },
};

const fileAt = (path: string): TFile => Object.assign(new TFile(), { path, extension: 'md' });

/** The plugin's command and menu, in a vault whose library holds one book. */
function registered() {
  const app = new App();
  let active: TFile | null = null;
  const menus: ((menu: unknown, file: unknown) => void)[] = [];
  app.workspace = { getActiveFile: () => active, on: (name: string, listen: (menu: unknown, file: unknown) => void) => { if (name === 'file-menu') menus.push(listen); return {}; } } as unknown as App['workspace'];
  const commands: { readonly name: string; readonly checkCallback: (checking: boolean) => boolean }[] = [];
  const plugin = { app, registerEvent: () => undefined, addCommand: (command: (typeof commands)[number]) => { commands.push(command); } } as unknown as Plugin;
  const openAt = vi.fn(() => Promise.resolve());
  const library = { load: () => Promise.resolve(), getSnapshot: () => ({ loaded: true, books: [{ sha256: HELD }] }) };
  registerShowInBook(plugin, { origins: { load: () => Promise.resolve(), of: (path) => ORIGINS[path] ?? null }, importer: { openAt, library } as never });
  return {
    openAt,
    /** The command, in the note at `path`; whether it is offered there. */
    command: (path: string | null, checking: boolean): boolean | undefined => {
      active = path === null ? null : fileAt(path);
      return commands[0]?.checkCallback(checking);
    },
    /** The entries the plugin adds to a file's menu, by their titles, each with its press. */
    menu: (file: unknown): Map<string, () => void> => {
      const entries = new Map<string, () => void>();
      const addItem = (build: (item: unknown) => void): void => {
        let title = '';
        const item = { setTitle: (text: string) => { title = text; return item; }, setIcon: () => item, onClick: (press: () => void) => { entries.set(title, press); return item; } };
        build(item);
      };
      for (const listen of menus) listen({ addItem }, file);
      return entries;
    },
  };
}

const PLACE = { page: 4, top: null, rect: null, color: null, frame: parts };

describe('Show in the book', () => {
  it('stands in the menu of an imported note alone, and opens its book at the frame', async () => {
    const { menu, openAt } = registered();
    expect([menu(fileAt('Beasts/My own.md')).size, menu({ path: 'Beasts/Hound.md' }).size]).toEqual([0, 0]);
    menu(fileAt('Beasts/Hound.md')).get('Show in the book')?.();
    await vi.waitFor(() => expect(openAt).toHaveBeenCalledWith(HELD, PLACE));
    expect(told).toEqual([]);
  });

  it('is a command in such a note, and in no other', async () => {
    const { command, openAt } = registered();
    expect([command(null, true), command('Beasts/My own.md', true), command('Beasts/Hound.md', true)]).toEqual([false, false, true]);
    expect(openAt).not.toHaveBeenCalled();
    command('Beasts/Hound.md', false);
    await vi.waitFor(() => expect(openAt).toHaveBeenCalledWith(HELD, PLACE));
  });

  it('says in one sentence that the book is gone, and opens nothing', async () => {
    const { command, openAt } = registered();
    command('Beasts/Lost.md', false);
    await vi.waitFor(() => expect(told).toEqual(['This book is no longer in the library.']));
    expect(openAt).not.toHaveBeenCalled();
  });
});
