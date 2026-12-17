import { useEffect } from 'react';
import { providerCalls } from '../../../../books/bookProvider';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';
import { tabs, type Tab } from '../types';
import { useBookProvider } from './useBookCards';

const WITHOUT_BOOKS: readonly Tab[] = tabs.filter((tab) => tab !== 'books');

/** The tab strip's tabs, in order: Books only while a book provider is registered. */
export function useShownTabs(): readonly Tab[] {
  return useBookProvider() ? tabs : WITHOUT_BOOKS;
}

/**
 * The asset manager's Books tab, left for Tokens when the provider goes. What it returns shows the tab and has the
 * provider ask for a PDF for the selected collection; null without a provider.
 */
export function useBooksTab(activeTab: Tab, changeTab: (tab: Tab) => void, collection: string): (() => void) | null {
  const provider = useBookProvider();

  useEffect(() => {
    if (!provider && activeTab === 'books') changeTab('tokens');
  }, [provider, activeTab, changeTab]);

  const addBook = useStableCallback((): void => {
    if (!provider) return;
    changeTab('books');
    providerCalls.add(provider, collection);
  });
  return provider ? addBook : null;
}
