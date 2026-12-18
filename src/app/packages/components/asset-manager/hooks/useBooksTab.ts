import { useEffect } from 'react';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';
import { tabs, type Tab } from '../types';
import { useBookProvider } from './useBookCards';

const WITHOUT_BOOKS: readonly Tab[] = tabs.filter((tab) => tab !== 'books');

/** The tab strip's tabs, in order: Books only while a book provider is registered. */
export function useShownTabs(): readonly Tab[] {
  return useBookProvider() ? tabs : WITHOUT_BOOKS;
}

/**
 * The asset manager's Books tab, left for Tokens when the provider goes (`giveWay`, which keeps the Armarium where it
 * shows). What it returns shows the tab and has the provider ask for a PDF for the selected collection; null without
 * a provider.
 */
export function useBooksTab(activeTab: Tab, changeTab: (tab: Tab) => void, giveWay: (tab: Tab) => void, collection: string): (() => void) | null {
  const provider = useBookProvider();

  useEffect(() => {
    if (!provider && activeTab === 'books') giveWay('tokens');
  }, [provider, activeTab, giveWay]);

  const addBook = useStableCallback((): void => {
    if (!provider) return;
    changeTab('books');
    provider.add(collection);
  });
  return provider ? addBook : null;
}
