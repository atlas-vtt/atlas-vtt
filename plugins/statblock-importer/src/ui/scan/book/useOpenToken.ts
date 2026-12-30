import { tokenGrid, type GridToken } from '../../../scanJob/book/tokenGrid';
import { useBookView, useDraft } from './BookContext';

/** The token open in the strip; `null` while the grid shows, and once it is gone. `art`: the grid holds those made of statblocks' art too. */
export function useOpenToken(art: boolean): GridToken | null {
  const { token } = useBookView().viewer;
  const { waiting, done } = tokenGrid(useDraft(), art);
  return token === null ? null : [...waiting, ...done].find(({ key }) => key === token) ?? null;
}
