import type { App, TFile } from 'obsidian';
import { t } from '../i18n';
import { sha256Hex } from '../library/pdfLocator';
import { PdfPicker } from './pdfPicker';
import { openModal } from './overAtlas';
import { showNotice } from '../ui/notice/notices';

/**
 * A book's PDF looked for by hand, and shown in the vault: the picked file must have the book's
 * hash, a PDF of the vault or one from the computer alike.
 */

export interface PickedPdf {
  /** A PDF of the vault with the book's hash. */
  readonly vault: (file: TFile) => void;
  /** A PDF from the computer with the book's hash. */
  readonly computer: (file: File) => void;
}

/** Asks for the PDF of the book with this hash; another PDF is refused with a message. */
export function pickBookPdf(app: App, book: { readonly sha256: string; readonly title: string }, picked: PickedPdf): void {
  const check = async (name: string, data: () => Promise<ArrayBuffer>, take: () => void): Promise<void> => {
    if ((await sha256Hex(await data())) === book.sha256) take();
    else showNotice(t('library.otherPdf', { file: name, title: book.title }));
  };
  openModal(new PdfPicker(
    app,
    (file) => void check(file.name, () => app.vault.readBinary(file), () => picked.vault(file)),
    (file) => void check(file.name, () => file.arrayBuffer(), () => picked.computer(file)),
  ));
}

const FILE_EXPLORER = 'file-explorer';

/**
 * Shows the file in the vault's file explorer, with the left sidebar expanded and the explorer made and loaded where
 * it was not yet (Obsidian starts a collapsed sidebar's explorer deferred, without its own view). Opens the file
 * only where no explorer can show it: its core plugin is off.
 */
export async function revealInVault(app: App, path: string): Promise<void> {
  const file = app.vault.getFileByPath(path);
  if (!file) return;
  const found = app.workspace.getLeavesOfType(FILE_EXPLORER)[0];
  const explorer = found ?? await app.workspace.ensureSideLeaf(FILE_EXPLORER, 'left', { reveal: false });
  await app.workspace.revealLeaf(explorer);
  await explorer.loadIfDeferred();
  // The explorer's `revealInFolder` is read by its shape: Obsidian does not publish it.
  const reveal: unknown = Reflect.get(explorer.view, 'revealInFolder');
  if (typeof reveal === 'function') {
    Reflect.apply(reveal, explorer.view, [file]);
    return;
  }
  if (!found) explorer.detach();
  await app.workspace.getLeaf('tab').openFile(file);
}
