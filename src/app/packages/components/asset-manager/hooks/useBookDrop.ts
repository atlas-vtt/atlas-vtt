import { useEffect, type RefObject } from 'react';
import { TFile, type App } from 'obsidian';
import { bookProvider } from '../../../../books/bookProvider';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';
import { isRecord } from '../../../../utils/guards';

const PDF_TYPE = 'application/pdf';

const isPdfFile = (file: File): boolean => file.type === PDF_TYPE || file.name.toLowerCase().endsWith('.pdf');

const isPdf = (file: unknown): file is TFile => file instanceof TFile && file.extension.toLowerCase() === 'pdf';

/** The vault PDFs a drag from Obsidian's file explorer carries (`app.dragManager`, undocumented): read through guards. */
export function draggedVaultPdfs(app: App): TFile[] {
  const manager: unknown = Reflect.get(app, 'dragManager');
  const draggable: unknown = isRecord(manager) ? manager.draggable : null;
  if (!isRecord(draggable)) return [];
  if (draggable.type === 'file') return isPdf(draggable.file) ? [draggable.file] : [];
  if (draggable.type === 'files' && Array.isArray(draggable.files)) return draggable.files.filter(isPdf);
  return [];
}

const carriesPdf = (transfer: DataTransfer): boolean =>
  Array.from(transfer.items).some((item) => item.kind === 'file' && item.type === PDF_TYPE);

/**
 * PDFs dropped on the asset manager while `active` (its Books tab shows): from the computer or the vault's file
 * explorer, each handed to the book provider for the selected collection. The rest of a drop goes where it went before.
 */
export function useBookDrop(app: App, active: boolean, collection: string, container: RefObject<HTMLElement | null>): void {
  const drop = useStableCallback((files: readonly (File | TFile)[]): void => {
    const provider = bookProvider.get();
    if (provider) for (const file of files) provider.drop(file, collection);
  });

  useEffect(() => {
    // On the window, ahead of the document: the map import there opens its creator with the images of the same drop,
    // which closes this tab's drop before a later listener would hear it.
    const win = container.current?.win;
    if (!active || !win) return undefined;
    const over = (event: DragEvent): boolean => container.current !== null && event.composedPath().includes(container.current);
    const onDragOver = (event: DragEvent): void => {
      const transfer = event.dataTransfer;
      if (!transfer || !over(event) || (!carriesPdf(transfer) && draggedVaultPdfs(app).length === 0)) return;
      event.preventDefault();
      transfer.dropEffect = 'copy';
    };
    const onDrop = (event: DragEvent): void => {
      if (!event.dataTransfer || !over(event)) return;
      const files = [...Array.from(event.dataTransfer.files).filter(isPdfFile), ...draggedVaultPdfs(app)];
      if (files.length === 0) return;
      event.preventDefault();
      drop(files);
    };
    win.addEventListener('dragover', onDragOver, true);
    win.addEventListener('drop', onDrop, true);
    return () => {
      win.removeEventListener('dragover', onDragOver, true);
      win.removeEventListener('drop', onDrop, true);
    };
  }, [app, active, container, drop]);
}
