import { useEffect, useMemo } from 'react';
import type { BookSession } from '../../book/BookSession';
import type { PanelView, ViewPlace } from './PanelContext';
import { ViewChoices } from './viewChoices';

/** A view of a book as the panel layer hands it to the book's page (`BookOverlay`). */
export interface ShownView {
  readonly number: number;
  /** Whether it is the book's view, and the way to hear it become the book's (`ViewRole`). */
  readonly role: { readonly keepsBook: boolean; onPromote(listener: () => void): () => void };
  readonly openView: (place: ViewPlace) => boolean;
  readonly canOpenView: () => boolean;
}

/** The view of the book the page shows, its choices its own (`viewChoices.ts`) once the book's session is open. */
export function usePanelView(job: BookSession | null, view: ShownView | undefined): PanelView | null {
  const choices = useMemo(() => (job && view ? new ViewChoices(job, view.role.keepsBook) : null), [job, view]);
  useEffect(() => (choices && view ? view.role.onPromote(() => choices.promote()) : undefined), [choices, view]);
  return useMemo(() => (view && choices ? { number: view.number, choices, openView: view.openView, canOpenView: view.canOpenView } : null), [view, choices]);
}
