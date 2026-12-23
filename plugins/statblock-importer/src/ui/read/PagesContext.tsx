import React, { createContext, useContext } from 'react';
import type { PageView, PageViewAction } from './pageView';

/**
 * What both of a book's tabs share and change as the pages move: the page in view, the layout and the zoom, with their
 * reducer. Apart from the panel's value, which stays as long as the panel shows the book.
 */
export interface Pages {
  readonly viewer: PageView;
  readonly dispatch: React.Dispatch<PageViewAction>;
}

const PagesContext = createContext<Pages | null>(null);

export function PagesProvider({ value, children }: { value: Pages; children: React.ReactNode }): React.JSX.Element {
  return <PagesContext.Provider value={value}>{children}</PagesContext.Provider>;
}

export function usePages(): Pages {
  const pages = useContext(PagesContext);
  if (!pages) throw new Error('This part of the book needs its pages.');
  return pages;
}
