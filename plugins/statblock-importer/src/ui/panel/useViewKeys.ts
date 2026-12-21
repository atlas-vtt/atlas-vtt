import { useEffect } from 'react';
import type { ScanKeys } from '../read/scanKeys';
import type { PanelView } from './PanelContext';

interface ViewKeyOptions {
  /** Closes this view (`Panel.close`); none where the book has no panel of its own. */
  readonly close: (() => void) | undefined;
  /** Stashes this view (`Panel.stash`); none where the book has no panel of its own. */
  readonly stash: (() => void) | undefined;
  readonly view: PanelView | undefined;
  /** The page in view, which another view opens at. */
  readonly page: number;
  /** True while an import holds the book inert, and its panel with it. */
  readonly disabled: boolean;
}

/**
 * The view's own letters: W closes this view as its close button does, the book's other views staying; M stashes it
 * as its stash button does, and in a window of its own, which has no stash, does nothing but keeps the key; D opens the
 * page in view in another view, as the page's menu does, and does nothing where the book has as many views as it may,
 * the key still the book's there so nothing under the book takes it.
 */
export function useViewKeys(keys: ScanKeys, { close, stash, view, page, disabled }: ViewKeyOptions): void {
  useEffect(() => keys.useAction('close', () => {
    if (disabled || !close) return false;
    close();
    return true;
  }), [keys, close, disabled]);
  useEffect(() => keys.useAction('stash', () => {
    if (disabled || !stash) return false;
    stash();
    return true;
  }), [keys, stash, disabled]);
  useEffect(() => keys.useAction('duplicate', () => {
    if (disabled || !view) return false;
    if (view.canOpenView()) view.openView({ page, top: null });
    return true;
  }), [keys, view, page, disabled]);
}
