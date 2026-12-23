import React, { createContext, useContext } from 'react';
import { fileNumbers, type PageNumbers } from '../../read/pageNumbers';

const PageNumbersContext = createContext<PageNumbers | null>(null);

/** Outside the reader, the file's count, read without a bound: a caller that goes to a page keeps it inside the book. */
const COUNTED = fileNumbers(Number.MAX_SAFE_INTEGER);

export function PageNumbersProvider({ value, children }: { value: PageNumbers; children: React.ReactNode }): React.JSX.Element {
  return <PageNumbersContext.Provider value={value}>{children}</PageNumbersContext.Provider>;
}

/** The book's page numbers in the reader: printed where they are known; the file's count elsewhere, as in the token tab. */
export function usePageNumbers(): PageNumbers {
  return useContext(PageNumbersContext) ?? COUNTED;
}
