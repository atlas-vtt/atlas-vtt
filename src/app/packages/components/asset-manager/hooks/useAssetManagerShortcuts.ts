import { useEffect, type RefObject } from 'react';
import { Scope, type App } from 'obsidian';
import type { StripPlace, TabStrip } from './usePluginTabs';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';

const SEARCH_INPUT = '.atlas-asset-manager-search input';

/**
 * The asset manager's Cmd/Ctrl shortcuts (Ctrl off macOS): F focuses the search, 1 to 9 switch
 * to the strip's places in their order (Atlas's tabs, then other plugins'), N opens the Create
 * menu. Obsidian binds all of them (Search current file, Go to tab #n, New note) and handles them
 * before any listener of ours, so they sit in a key
 * scope, which Obsidian asks first; it is pushed only while the manager is open with no dialog of
 * its own over it. Their controls show them in their tooltips (`modShortcut`).
 */
export function useAssetManagerShortcuts(
  app: App,
  active: boolean,
  container: RefObject<HTMLElement | null>,
  strip: Pick<TabStrip, 'places' | 'goTo'>,
  openCreateMenu: () => void,
): void {
  const goTo = useStableCallback((place: StripPlace) => strip.goTo(place));
  const { places } = strip;
  const onCreate = useStableCallback(openCreateMenu);

  useEffect(() => {
    if (!active) return undefined;
    const scope = new Scope(app.scope);
    scope.register(['Mod'], 'f', () => {
      const input = container.current?.querySelector<HTMLInputElement>(SEARCH_INPUT);
      input?.focus();
      input?.select();
      return false;
    });
    places.slice(0, 9).forEach((place, index) => {
      scope.register(['Mod'], String(index + 1), () => {
        goTo(place);
        return false;
      });
    });
    scope.register(['Mod'], 'n', () => {
      onCreate();
      return false;
    });
    app.keymap.pushScope(scope);
    return () => app.keymap.popScope(scope);
  }, [app, active, container, places, goTo, onCreate]);
}
