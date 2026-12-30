import { useEffect } from 'react';
import { tokenGrid, type GridToken } from '../../../scanJob/book/tokenGrid';
import { useBookView, useDraft } from './BookContext';

/** The token open in the strip; `null` while the grid shows, and once it is gone. `art`: the grid holds those made of statblocks' art too. */
export function useOpenToken(art: boolean): GridToken | null {
  const { viewer: { token }, dispatch } = useBookView();
  const { waiting, done } = tokenGrid(useDraft(), art);
  const open = token === null ? null : [...waiting, ...done].find(({ key }) => key === token) ?? null;
  const gone = token !== null && open === null;
  useEffect(() => {
    if (gone) dispatch({ type: 'back' });
  }, [gone, dispatch]);
  return open;
}
