import { Modal, type App } from 'obsidian';
import { createRoot, type Root } from 'react-dom/client';
import { ATLAS_NATIVE_MODAL_CLASSES } from '../../ui/nativeModal';
import { FetchedNotes } from '../notes/fetchedNotes';
import type { FetchText } from '../publishedVersion';
import type { UpdatesStore } from '../updatesStore';
import { UpdatesWindow, type UpdatesActions } from './UpdatesWindow';

export interface UpdatesModalOptions {
  readonly store: UpdatesStore;
  readonly fetch: FetchText;
  readonly actions: Omit<UpdatesActions, 'close'>;
  readonly initialId: string | null;
  readonly onClose: () => void;
}

/** Obsidian's modal around one React root; Obsidian owns focus and Escape. The service opens it in the main window. */
export class UpdatesModal extends Modal {
  private root: Root | undefined;
  private readonly fetched: FetchedNotes;

  constructor(app: App, private readonly options: UpdatesModalOptions) {
    super(app);
    this.fetched = new FetchedNotes(options.fetch);
  }

  onOpen(): void {
    this.modalEl.addClass(...ATLAS_NATIVE_MODAL_CLASSES, 'atlas-updates-modal');
    this.titleEl.empty();
    this.root = createRoot(this.contentEl);
    this.root.render(<UpdatesWindow store={this.options.store} fetched={this.fetched} initialId={this.options.initialId}
      actions={{ ...this.options.actions, close: () => this.close() }} />);
  }

  onClose(): void {
    this.root?.unmount();
    this.root = undefined;
    this.fetched.close();
    this.contentEl.empty();
    this.options.onClose();
  }
}
