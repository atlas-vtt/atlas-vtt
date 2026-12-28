import { fileInputAttrs } from '../platform/fileInputAccept';

export interface FilePick {
  /** File endings the picker offers, as an `accept` attribute (`.png,.webp`). */
  accept?: string;
  multiple?: boolean;
  /** A folder is chosen; every file in it and its folders comes back. */
  folder?: boolean;
}

/** Opens the system's file picker in `doc`; `then` gets what was chosen, nothing where it was cancelled. */
export function pickFiles(doc: Document, pick: FilePick, then: (files: File[]) => void): void {
  const attr: Record<string, string | boolean> = { ...(pick.accept && fileInputAttrs(pick.accept)), ...(pick.multiple && { multiple: true }), ...(pick.folder && { webkitdirectory: true }) };
  const input = doc.body.createEl('input', { type: 'file', cls: 'atlas-hidden-file-input', attr });
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    input.remove();
    if (files.length > 0) then(files);
  });
  input.addEventListener('cancel', () => input.remove());
  input.click();
}
