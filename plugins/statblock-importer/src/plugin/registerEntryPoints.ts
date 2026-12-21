import { TFile, type Plugin } from 'obsidian';
import { t, type MessageKey } from '../i18n';
import type { Importer } from './Importer';
import { extractsIn } from './extracts';
import { titleOf } from '../library/libraryModel';
import type { SessionSummary } from '../book/BookSessions';
import { StatusPill } from './StatusPill';
import type { Shelf } from '../shelf/Shelf';
import { openModal } from './overAtlas';
import { ShelfSearchModal } from './shelfModal';

/**
 * Tabs of older builds: a book opens in its panel over the Atlas view now, and the import tab is gone; these would say the plugin is
 * gone. `atlas-statblock-importer` was the import tab.
 */
const RETIRED_VIEWS = ['atlas-statblock-importer', 'atlas-statblock-importer-start', 'atlas-statblock-importer-scan'] as const;

/** The names of the ways in: of extracting statblocks, or of a build that only reads books and makes tokens. */
const NAMES = {
  extracts: { ribbon: 'entry.ribbon', command: 'entry.command', startCommand: 'entry.startCommand', fileMenu: 'entry.fileMenu' },
  tokens: { ribbon: 'tokens.showBooks', command: 'tokens.command', startCommand: 'tokens.showBooks', fileMenu: 'tokens.fileMenu' },
} as const satisfies Record<string, Record<string, MessageKey>>;

/**
 * Every way into the importer (plan §8.1): the commands (the search of all books among them), the ribbon's books (on Atlas's Books tab), the file menu of a
 * vault PDF and, where statblocks are extracted, the resume pill of their readings. A book opens in its panel over the
 * Atlas view.
 */
export function registerEntryPoints(plugin: Plugin, importer: Importer, shelf: Shelf | null = null): void {
  const { app } = plugin;
  const extracts = extractsIn(importer.sessions);
  const names = extracts ? NAMES.extracts : NAMES.tokens;
  app.workspace.onLayoutReady(() => {
    for (const type of RETIRED_VIEWS) app.workspace.getLeavesOfType(type).forEach((leaf) => leaf.detach());
  });
  plugin.addRibbonIcon('library', t(names.ribbon), () => importer.openBooks());

  plugin.addCommand({ id: 'import-pdf', name: t(names.command), callback: () => importer.pickPdf() });
  plugin.addCommand({ id: 'open-start', name: t(names.startCommand), callback: () => importer.openBooks() });
  if (shelf) plugin.addCommand({ id: 'search-all-books', name: t('book.find.command'), callback: () => openModal(new ShelfSearchModal(app, shelf)) });

  plugin.registerEvent(app.workspace.on('file-menu', (menu, file) => {
    if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'pdf') return;
    menu.addItem((item) => item.setTitle(t(names.fileMenu)).setIcon('scan-text').onClick(() => void importer.openVaultPdf(file)));
  }));
  if (!extracts) return;

  // The resume pill lists the books being read but the ones a panel shows.
  const waiting = {
    subscribe: (listener: () => void): (() => void) => {
      const offs = [importer.sessions.subscribe(listener), importer.bookOverlay.subscribe(listener)];
      return () => offs.forEach((off) => off());
    },
    getSnapshot: () => importer.sessions.getSnapshot(),
  };
  const bookTitle = (job: SessionSummary): string => importer.library.getSnapshot().books.find((book) => book.sessionId === job.sessionId)?.title ?? titleOf(job.fileName, null);
  new StatusPill(plugin, waiting, () => importer.openSessionIds(), (sessionId) => void importer.open(sessionId), bookTitle);
}
