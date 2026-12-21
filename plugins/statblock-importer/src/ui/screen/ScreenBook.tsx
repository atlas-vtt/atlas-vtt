import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { t } from '../../i18n';
import type { Importer } from '../../plugin/Importer';
import { PanelModalProvider } from '../common/panelModal';
import { BookOpening } from '../panel/BookPage';
import { collectionOf, PanelProvider, type BookName, type Panel } from '../panel/PanelContext';
import type { ScanKeys } from '../read/scanKeys';
import { ScreenReader } from './ScreenReader';

/** What a book in Atlas's DM screen reaches of the importer. */
export type ScreenImporter = Pick<Importer, 'app' | 'settings' | 'library' | 'sessions' | 'openBook'>;

export interface ScreenBookProps {
  readonly sha256: string;
  readonly importer: ScreenImporter;
  readonly keys: ScanKeys;
  /** The box's width as it was shown, for the layout of the first pages. */
  readonly width: number;
  readonly zoom: number | null;
  readonly onZoom: (zoom: number) => void;
}

const none = (): void => undefined;
const unsubscribed = (): (() => void) => none;
/** A DM screen box never takes modal ownership of the whole Obsidian window. */
const SCREEN_MODAL = { modal: false, onModal: unsubscribed };

/**
 * A book of the library in a box of Atlas's DM screen, for reading: the book's session, the one its panel has where it
 * has one, else one made by opening its PDF, shown as it opens as a panel shows it. A book the library does not hold, or
 * whose PDF cannot be opened, is one quiet line. Atlas names the book above the box, and has no panel around it to
 * change: the panel's ways out do nothing here.
 */
export function ScreenBook({ sha256, importer, keys, width, zoom, onZoom }: ScreenBookProps): React.JSX.Element {
  const job = useSyncExternalStore(importer.sessions.subscribe, () => importer.sessions.forBook(sha256));
  const title = useSyncExternalStore(importer.library.subscribe, () => importer.library.getSnapshot().books.find((book) => book.sha256 === sha256)?.title ?? null);
  const [unopened, setUnopened] = useState(false);

  useEffect(() => {
    if (job || title === null) return undefined;
    let live = true;
    void importer.openBook(sha256).then((opened) => {
      if (live && !opened) setUnopened(true);
    });
    return () => {
      live = false;
    };
  }, [importer, job, sha256, title]);

  const panel = useMemo((): Panel | null => {
    if (!job) return null;
    const name: BookName = { subscribe: unsubscribed, getSnapshot: () => title ?? job.fileName };
    return { session: job, app: importer.app, settings: importer.settings, keys, name, collectionId: collectionOf(importer.library, sha256), showLibrary: none, pickPdf: none, showFull: none, setShape: none, hold: () => none, widen: () => false, canWiden: () => false };
  }, [job, importer, keys, title, sha256]);

  if (!panel && (title === null || unopened)) return <p className="asi-screen-book__missing">{t('reader.screen.missing')}</p>;
  if (!panel) return <BookOpening />;
  return (
    <PanelModalProvider panel={SCREEN_MODAL}>
      <PanelProvider value={panel}>
        <ScreenReader width={width} zoom={zoom} onZoom={onZoom} />
      </PanelProvider>
    </PanelModalProvider>
  );
}
