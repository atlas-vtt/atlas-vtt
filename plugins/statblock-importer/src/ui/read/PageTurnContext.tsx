import React, { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type RefObject } from 'react';
import type { ImporterSettings } from '../../plugin/importerSettings';
import type { TurnSounds } from './pageTurnSound';

/** How a book's pages turn: with a leaf turning over, and with the sound of paper (`sounds`; `null`: silent). */
export interface PageTurns {
  readonly animate: boolean;
  readonly sounds: TurnSounds | null;
}

/** Where no book's panel says otherwise, the pages change at once and silently. */
const STILL: PageTurns = { animate: false, sounds: null };

const PageTurnContext = createContext<PageTurns>(STILL);

export function PageTurnProvider({ value, children }: { value: PageTurns; children: React.ReactNode }): React.JSX.Element {
  return <PageTurnContext.Provider value={value}>{children}</PageTurnContext.Provider>;
}

export function usePageTurns(): PageTurns {
  return useContext(PageTurnContext);
}

/**
 * The page turns the settings ask for, followed as they change, with `sounds` to play: the window the book (`book`)
 * is in keeps its audio while the book shows there.
 */
export function useSettingsPageTurns(settings: ImporterSettings, sounds: TurnSounds, book: RefObject<HTMLElement | null>): PageTurns {
  const animate = useSyncExternalStore(settings.subscribe, () => settings.getSnapshot().pageTurnAnimation);
  const sound = useSyncExternalStore(settings.subscribe, () => settings.getSnapshot().pageTurnSound);
  useEffect(() => {
    const win = book.current?.ownerDocument.defaultView;
    return sound && win ? sounds.hold(win) : undefined;
  }, [book, sound, sounds]);
  return useMemo(() => ({ animate, sounds: sound ? sounds : null }), [animate, sound, sounds]);
}
