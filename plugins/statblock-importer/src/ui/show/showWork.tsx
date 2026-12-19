import React, { createContext, useContext } from 'react';
import type { ShowAction, ShowState } from './showState';

/** What the show tool's layers share: the area, its reducer, and the way to show it. */
export interface ShowWork {
  readonly state: ShowState;
  readonly dispatch: React.Dispatch<ShowAction>;
  readonly show: () => void;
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
