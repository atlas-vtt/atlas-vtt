import { act } from 'react';
import { onTestFinished } from 'vitest';
import { AtlasWatch } from '../../src/atlas/atlas';
import { BookSessions } from '../../src/book/BookSessions';
import { BookLibrary } from '../../src/library/BookLibrary';
import { PanelLayers } from '../../src/panels/PanelLayers';
import { BookOverlay } from '../../src/plugin/BookOverlay';
import { Importer } from '../../src/plugin/Importer';

/** What a test builds that holds panels, timers or listeners until the plugin's unload lets go of it; a function lets go of the rest (a sync's stop). */
export type Held = Importer | BookOverlay | PanelLayers | BookLibrary | BookSessions | AtlasWatch | (() => void);

function letGo(part: Held): void {
  if (part instanceof Importer) part.bookOverlay.closeAll();
  else if (part instanceof BookOverlay) part.closeAll();
  else if (part instanceof PanelLayers) part.release();
  else if (part instanceof BookLibrary) void part.dispose(Promise.resolve());
  else if (part instanceof BookSessions) void part.dispose();
  else if (part instanceof AtlasWatch) part.stop();
  else part();
}

/**
 * Lets go of `part` and `more` once the running test ends, passed or failed, as the plugin's `onunload` does. A panel
 * left standing keeps its React root and its timers: those run on Node's clock, which outlives the test's jsdom page,
 * and one that fires once the page has gone throws where nothing catches it.
 */
export function unloadAfterTest<T extends Held>(part: T, ...more: Held[]): T {
  onTestFinished(() => {
    act(() => {
      for (const each of [part, ...more]) letGo(each);
    });
  });
  return part;
}
