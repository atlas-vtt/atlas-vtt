import type { App } from 'obsidian';
import type React from 'react';
import { t } from '../../i18n';
import { titleOf } from '../../library/libraryModel';
import type { BookSession } from '../../book/BookSession';
import { showNotice } from '../notice/notices';

/**
 * Links to a place in a book, written as the user's link settings write links (`generateMarkdownLink`), named
 * "<book>, p. N", copied with a short notice or dragged out as text: into a note, or onto Atlas's map as a pin.
 */

/** The Markdown link to `subpath` (without its `#`) on `page`, zero-based; `null` where the book's PDF is not in the vault. */
export function bookLink(app: App, job: Pick<BookSession, 'source' | 'fileName'>, subpath: string, page: number): string | null {
  const path = job.source.kind === 'vault' ? job.source.path : null;
  const file = path ? app.vault.getFileByPath(path) : null;
  if (!file) return null;
  const book = titleOf(job.fileName, file.path);
  return app.fileManager.generateMarkdownLink(file, '', `#${subpath}`, t('reader.link.alias', { book, page: page + 1 }));
}

/** Copies the link, and says so; a book whose PDF is not in the vault says it has no link. */
export function copyLink(link: string | null): void {
  if (link === null) {
    showNotice(t('reader.link.notInVault'));
    return;
  }
  navigator.clipboard.writeText(link).then(
    () => showNotice(t('reader.link.copied')),
    (error: unknown) => console.error('[Atlas Statblock Importer] The link could not be copied', error),
  );
}

/** Hands the link to what the drag is dropped on as text; nothing is dragged without one. */
export function dragLink(event: React.DragEvent, link: string | null): void {
  if (link === null) {
    event.preventDefault();
    return;
  }
  event.dataTransfer.setData('text/plain', link);
  event.dataTransfer.effectAllowed = 'copy';
}
