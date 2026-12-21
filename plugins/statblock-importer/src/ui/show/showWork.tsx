import React, { createContext, useContext } from 'react';
import type { PagePicture } from '../../read/pagePictures';
import type { PageArea } from './handout';
import type { ShowAction, ShowState } from './showState';

/** What the show tool's layers share: the area, its reducer, the way to show it, the pictures of the pages shown, and the area shown. */
export interface ShowWork {
  readonly state: ShowState;
  readonly dispatch: React.Dispatch<ShowAction>;
  readonly show: () => void;
  readonly pictures: ReadonlyMap<number, readonly PagePicture[]>;
  /** Shows a picture of a page at once. */
  readonly showPicture: (page: number, picture: PagePicture) => void;
  /** The area players are shown now, where it was shown from this tool; `null` where that is not known. */
  readonly shown: PageArea | null;
}

const ShowContext = createContext<ShowWork | null>(null);

export function ShowWorkProvider({ value, children }: { value: ShowWork; children: React.ReactNode }): React.JSX.Element {
  return <ShowContext.Provider value={value}>{children}</ShowContext.Provider>;
}

export function useShowWork(): ShowWork {
  const work = useContext(ShowContext);
  if (!work) throw new Error('This part of the page needs the show tool.');
  return work;
}
