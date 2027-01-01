import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BookX } from 'lucide-react';
import { t } from '../../i18n';
import type { BookPdf } from '../../library/libraryModel';
import { Button, Skeleton, SkeletonGroup, useLoadingReveal } from '../common/primitives';
import type { PlaceInbox } from '../../read/placeInbox';
import type { ScanKeys } from '../read/scanKeys';
import { BookShell } from './BookShell';
import { collectionOf, PanelProvider, type BookName, type Panel } from './PanelContext';
import type { PanelImporter } from './panelImporter';
import type { KeptView } from './keptView';
import { usePanelView, type ShownView } from './usePanelView';

/** While the book's PDF is opened: the shape of the book's bar and pages, after a moment. */
export function BookOpening(): React.JSX.Element | null {
  const shown = useLoadingReveal(true);
  if (!shown) return null;
  return (
    <SkeletonGroup label={t('library.opening')} className="asi-book-opening">
      <span className="asi-book-opening__bar"><Skeleton shape="pill" width="40%" /></span>
      <span className="asi-book-opening__pages"><Skeleton className="asi-book-opening__page" /><Skeleton className="asi-book-opening__page" /></span>
    </SkeletonGroup>
  );
}

function MissingBook({ sha256, title, pdf, importer }: { sha256: string; title: string; pdf: BookPdf | undefined; importer: PanelImporter }): React.JSX.Element {
  const file = pdf?.kind === 'vault' ? pdf.path.slice(pdf.path.lastIndexOf('/') + 1) : null;
  const was = pdf?.kind === 'missing' ? pdf.was ?? null : null;
  return (
    <section className="asi-library-empty asi-library-missing" aria-labelledby="asi-library-missing">
      <BookX className="asi-library-empty__icon" aria-hidden="true" />
      <h2 className="asi-library-empty__title" id="asi-library-missing">{file ? t('reader.unopened.unavailable', { file }) : t('library.missing.title')}</h2>
      {!file && <p className="asi-library-empty__lede">{was === null ? t('library.missing.lede', { title }) : t('library.missing.gone', { title, path: was })}</p>}
      <div className="asi-library-missing__actions">
        <Button type="button" variant="secondary" onClick={importer.showLibrary}>{t('library.back')}</Button>
        <Button type="button" variant="default" onClick={() => importer.findPdf({ sha256, title })}>{t('library.findPdf')}</Button>
      </div>
    </section>
  );
}

/** Where the book's PDF is, as one value: a new one says the library found it, or lost it. */
function placeKey(pdf: BookPdf | undefined): string {
  return pdf?.kind === 'vault' ? `vault:${pdf.path}` : pdf?.kind ?? 'unknown';
}

/**
 * A book in its panel over the Atlas view: its job of this session, or one made by opening its PDF,
 * which opens on its draft without reading the pages again; nothing is read for statblocks until the
 * user asks. A book whose PDF is missing is opened once the library finds the PDF. Forgetting it asks
 * first, then shows the books. Its parts reach the book's session, the settings, the keys and the ways out through one
 * value (`PanelContext`).
 */
export function BookPage({ sha256, keys, inbox, name, importer, kept, view }: { sha256: string; keys: ScanKeys; inbox: PlaceInbox; name: BookName; importer: PanelImporter; kept?: KeptView; view?: ShownView }): React.JSX.Element {
  const job = useSyncExternalStore(importer.sessions.subscribe, () => importer.sessions.forBook(sha256));
  const title = useSyncExternalStore(name.subscribe, name.getSnapshot);
  const pdfOf = (): BookPdf | undefined => importer.library.getSnapshot().books.find((book) => book.sha256 === sha256)?.pdf;
  const pdf = useSyncExternalStore(importer.library.subscribe, pdfOf);
  const place = placeKey(pdf);
  // Where the PDF was when it could not be opened: the book is missing until the library knows another place.
  const [missingAt, setMissingAt] = useState<string | null>(null);
  // A book being forgotten, or whose panel goes, is not opened again once its job is gone: the page stays while it fades.
  const leaving = useRef(false);

  useEffect(() => importer.onClosing(() => { leaving.current = true; }), [importer]);

  useEffect(() => {
    if (leaving.current || job) return undefined;
    let live = true;
    void importer.openBook(sha256).then((opened) => {
      if (live && !opened && !leaving.current) setMissingAt(place);
    });
    return () => {
      live = false;
    };
  }, [importer, job, sha256, place]);

  useEffect(() => {
    if (job || pdf?.kind !== 'vault' || missingAt !== place) return undefined;
    return importer.library.onPdfRetry(sha256, () => {
      if (!leaving.current) void importer.openBook(sha256);
    });
  }, [importer, job, sha256, pdf, missingAt, place]);

  const shown = usePanelView(job, view);
  const panel = useMemo((): Panel | null => (job ? { session: job, app: importer.app, settings: importer.settings, keys, name, collectionId: collectionOf(importer.library, sha256), showLibrary: importer.showLibrary, close: importer.close, stash: importer.stash, pickPdf: importer.pickPdf, showFull: importer.showFull, setShape: importer.setShape, hold: importer.hold, widen: importer.widen, canWiden: importer.canWiden, ...(kept && { kept }), ...(shown && { view: shown }) } : null), [job, importer, keys, name, kept, shown, sha256]);
  // A book open while its PDF leaves the vault shows that it is missing, as it does once opened anew.
  if (place === 'missing' || (!panel && missingAt === place)) return <MissingBook sha256={sha256} title={title} pdf={pdf} importer={importer} />;
  if (!panel) return <BookOpening />;
  return (
    <PanelProvider value={panel}><BookShell inbox={inbox} /></PanelProvider>
  );
}
