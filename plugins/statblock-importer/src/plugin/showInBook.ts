import { TFile, type Plugin } from 'obsidian';
import { t } from '../i18n';
import type { NoteOrigin, NoteOrigins } from '../store/noteOrigins';
import { showNotice } from '../ui/notice/notices';
import type { Importer } from './Importer';

/** What the way from a note to its printed statblock needs. */
export interface ShowInBookParts {
  readonly origins: Pick<NoteOrigins, 'load' | 'of'>;
  readonly importer: Pick<Importer, 'openAt'> & { readonly library: Pick<Importer['library'], 'load' | 'getSnapshot'> };
}

/** Opens the Book on the page the statblock is printed on, its frame outlined; a Book the library no longer has is said to be gone. */
export async function showInBook({ importer }: Pick<ShowInBookParts, 'importer'>, { sha256, parts }: NoteOrigin): Promise<void> {
  await importer.library.load();
  if (!importer.library.getSnapshot().books.some((book) => book.sha256 === sha256)) {
    showNotice(t('reader.screen.missing'));
    return;
  }
  await importer.openAt(sha256, { page: parts[0]?.page ?? 0, top: null, rect: null, color: null, frame: parts });
}

/** "Show in the book", for a note an Import wrote: a command, and an entry in the note's menu. */
export function registerShowInBook(plugin: Plugin, parts: ShowInBookParts): void {
  const { app } = plugin;
  void parts.origins.load();
  plugin.addCommand({
    id: 'show-in-book',
    name: t('print.showInBook'),
    checkCallback: (checking) => {
      const file = app.workspace.getActiveFile();
      const origin = file && parts.origins.of(file.path);
      if (!origin) return false;
      if (!checking) void showInBook(parts, origin);
      return true;
    },
  });
  plugin.registerEvent(app.workspace.on('file-menu', (menu, file) => {
    const origin = file instanceof TFile ? parts.origins.of(file.path) : null;
    if (origin) menu.addItem((item) => item.setTitle(t('print.showInBook')).setIcon('book-open').onClick(() => void showInBook(parts, origin)));
  }));
}
