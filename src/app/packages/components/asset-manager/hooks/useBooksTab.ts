import { useEffect, useMemo } from 'react';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';
import type { Tab } from '../types';
import { useBookProvider } from './useBookCards';
import { useAtlasSettings } from '../../../../keyboard/useMapHotkeys';
import { shownTabs } from '../../../../modules/optionalModules';

const NONE: readonly string[] = [];

/** The tab strip's tabs, in order, without those the GM hid; the same array while that stays. */
export function useShownTabs(): readonly Tab[] {
  const hidden = useAtlasSettings()?.get('hiddenTabs') ?? NONE;
  return useMemo(() => shownTabs(hidden), [hidden]);
}

/**
 * The asset manager's Books tab, left for Tokens when the GM hides it (`giveWay`, which keeps the Armarium where it
 * shows). What it returns shows the tab and has the provider ask for a PDF for the selected collection; null without
 * a provider.
 */
export function useBooksTab(activeTab: Tab, changeTab: (tab: Tab) => void, giveWay: (tab: Tab) => void, collection: string): (() => void) | null {
  const provider = useBookProvider();
  const hidden = !useShownTabs().includes(activeTab);

  useEffect(() => {
    if (hidden) giveWay('tokens');
  }, [hidden, giveWay]);

  const addBook = useStableCallback((): void => {
    if (!provider) return;
    changeTab('books');
    provider.add(collection);
  });
  return provider ? addBook : null;
}
