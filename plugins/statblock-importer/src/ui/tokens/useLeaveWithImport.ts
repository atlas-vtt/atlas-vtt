import { useEffect } from 'react';
import type { AtlasAssetManager } from '../../atlas/atlasViews';
import type { BookWork } from '../../book/bookWork';
import type { ImportOutcome } from '../../scanJob/book/importLeave';
import { showNotice } from '../notice/notices';
import { useAtlas, usePanel } from '../panel/PanelContext';
import { savingText } from '../scan/book/savingText';
import { useBookWork } from '../scan/useExtraction';

/** Atlas's token creator covers the book after this long. */
const COVERED_MS = 350;

/** Where the user is once the import ended: at the tokens in Atlas's asset manager, else back at the books. */
function arrive(manager: AtlasAssetManager, work: BookWork, outcome: ImportOutcome): void {
  switch (outcome.kind) {
    case 'imported':
      manager.openTokens(outcome.tokens);
      // Opened again, the book goes on where it was, not at what this import made.
      work.book.reopen();
      return;
    case 'failed': {
      const text = savingText(outcome.saving);
      if (text) showNotice(text);
      manager.openBooks();
      return;
    }
    case 'declined':
      manager.openBooks();
      return;
    case 'stopped':
  }
}

/**
 * An import of the token tool ends in Atlas's asset manager, not in the book: the book closes as Atlas's token creator
 * opens, or as an import that needs none ends. Only where the book has a panel to close and Atlas an asset manager.
 */
export function useLeaveWithImport(): void {
  const { close } = usePanel();
  const manager = useAtlas()?.assetManager ?? null;
  const work = useBookWork();
  useEffect(() => {
    if (!close || !manager) return undefined;
    return work.book.onLeave((outcome) => {
      // Under Atlas's token creator once that has faded in, so what lies behind the book never shows through.
      const covered = window.setTimeout(close, COVERED_MS);
      // Heard to its end though this view of the book is gone by then.
      void outcome.then((ended) => {
        window.clearTimeout(covered);
        close();
        arrive(manager, work, ended);
      });
    });
  }, [close, manager, work]);
}
