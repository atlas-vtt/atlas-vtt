import React, { useCallback, useEffect, useMemo, type RefObject } from 'react';
import { Keyboard } from 'lucide-react';
import { Platform } from 'obsidian';
import { t } from '../../i18n';
import { Dialog } from '../common/Dialog';
import { usePanel } from '../panel/PanelContext';
import { bookCheatSheetSections, type BookCheatSheetRow } from './bookKeys';
import { focusPages } from './pagesFocus';
import { useHoldKeys } from './useHoldKeys';

/** One row's keys and optional pointer gesture: keycaps grouped per combo, alternatives separated by "or". */
function RowKeys({ row }: { readonly row: BookCheatSheetRow }): React.JSX.Element {
  return (
    <span className="asi-cheat-sheet__keys">
      {row.combos.map((caps, index) => (
        <React.Fragment key={index}>
          {index > 0 && <span className="asi-cheat-sheet__or">{t('book.cheatSheet.or')}</span>}
          <kbd className="asi-cheat-sheet__combo">
            {caps.map((cap, capIndex) => <kbd key={capIndex} className="asi-cheat-sheet__cap">{cap}</kbd>)}
          </kbd>
        </React.Fragment>
      ))}
      {row.gesture && <span className="asi-cheat-sheet__gesture">{row.gesture}</span>}
    </span>
  );
}

interface BookCheatSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  /** The book's root element (`BookShell` or `ScreenReader`), where focus returns on close. */
  readonly root: RefObject<HTMLElement | null>;
  /** Override macOS modifier rendering in tests; defaults to `Platform.isMacOS`. */
  readonly mac?: boolean;
}

/**
 * The book reader's cheat sheet: a centred floating dialog over the book's window styled like Atlas's own cheat sheet,
 * listing every keyboard shortcut and gesture from `bookKeys.ts`. Holding the book's keys while open ensures no pages
 * turn behind it, Escape and `?` close it first, and focus returns to the book.
 */
export function BookCheatSheet({ open, onClose, root, mac = Platform.isMacOS }: BookCheatSheetProps): React.JSX.Element {
  const { keys } = usePanel();
  useHoldKeys(keys, open);
  useEffect(() => (open ? keys.useEscape(() => {
    onClose();
    return true;
  }, 'inside') : undefined), [keys, open, onClose]);

  const returnFocus = useCallback((): void => {
    const element = root.current;
    if (!element) return;
    if (element.querySelector('.asi-book-spread')) focusPages(element.querySelector('.asi-book-spread')!);
    else (element.closest<HTMLElement>('.asi-panel__host') ?? element).focus({ preventScroll: true });
  }, [root]);

  const sections = useMemo(() => bookCheatSheetSections(mac), [mac]);

  return (
    <Dialog
      open={open}
      title={t('book.cheatSheet.title')}
      icon={Keyboard}
      onClose={onClose}
      closeLabel={t('book.cheatSheet.close')}
      closeOnBackdrop
      returnFocus={returnFocus}
      className="asi-cheat-sheet"
      footer={<span className="asi-cheat-sheet__intro">{t('book.cheatSheet.intro')}</span>}
    >
      <div className="asi-cheat-sheet__sections">
        {sections.map((section) => (
          <section key={section.id} className="asi-cheat-sheet__section">
            <h3>{section.title}</h3>
            <dl>
              {section.rows.map((row) => (
                <div key={row.id} className="asi-cheat-sheet__row">
                  <dt>{row.label}</dt>
                  <dd><RowKeys row={row} /></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
