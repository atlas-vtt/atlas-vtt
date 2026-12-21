import React, { createContext, useContext } from 'react';
import type { FindMark } from './BookFind';
import type { FocusAction, ReaderFocus } from './readerFocus';

/** A place on a page to go to: the page, the height to show (page points), and what to light there. */
export interface PagePlace {
  readonly page: number;
  readonly top: number | null;
  readonly focus?: FocusAction;
  /** Scroll within the page only when the place lies outside the viewport (page-held search). */
  readonly ifHidden?: boolean;
}

/** What the parts of the Read tab share: what the pointer did, what the search marks, and the ways to a place and to a link. */
export interface Reader {
  readonly focus: ReaderFocus;
  readonly dispatchFocus: React.Dispatch<FocusAction>;
  readonly mark: FindMark | null;
  readonly go: (place: PagePlace) => void;
  /** The Markdown link to `subpath` on `page`; `null` where the PDF is not in the vault. */
  readonly link: (subpath: string, page: number) => string | null;
  /** True while the user is paging rapidly so pages defer reading text until they settle. */
  readonly pagingFast?: boolean;
  /** The entry of the contents pressed last, while its page is shown, and the way to say one was pressed. */
  readonly contents?: ContentsPick;
  /** The way back through the book's jumps: Back, and the page it leads to (`null` for nowhere). */
  readonly way?: { readonly back: () => boolean; readonly backTo: number | null };
}

/** An entry of the contents pressed: the one the reader is at while its page is shown, whichever else begins there. */
export interface ContentsPick {
  readonly pressed: string | null;
  readonly press: (key: string, page: number) => void;
}

const ReaderContext = createContext<Reader | null>(null);

export function ReaderProvider({ value, children }: { value: Reader; children: React.ReactNode }): React.JSX.Element {
  return <ReaderContext.Provider value={value}>{children}</ReaderContext.Provider>;
}

export function useReader(): Reader {
  const reader = useContext(ReaderContext);
  if (!reader) throw new Error('This part of the reader needs the Read tab.');
  return reader;
}

/** Reader context when mounted inside `ReaderView`, or `null` in Extract mode and standalone views. */
export function useOptionalReader(): Reader | null {
  return useContext(ReaderContext);
}
