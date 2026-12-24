import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { LabelTooltip } from '../common/primitives';
import { usePageCount, usePanel } from '../panel/PanelContext';
import { usePages } from './PagesContext';
import { usePageNumbers } from './PageNumbersContext';

/**
 * Where the book stands in its bar ("Pages 4–5 of 12", or by the numbers the pages print, "Pages 112–113", with the
 * file's count in its tooltip), and the way to type a page: a press turns it into a field of the same place, Enter goes
 * to the page typed (a printed number or label where the book's numbering is known, "p. 12", or "#12" for the file's
 * twelfth page), Escape and a press elsewhere give it up.
 */
export function PageField({ text, file = null }: { text: string; file?: string | null }): React.JSX.Element {
  const { viewer, dispatch } = usePages();
  const pageCount = usePageCount();
  const numbers = usePageNumbers();
  const { keys } = usePanel();
  const [typing, setTyping] = useState(false);
  const [value, setValue] = useState('');
  const field = useRef<HTMLInputElement>(null);
  // The field is as wide as the label it takes the place of, however long the label's text.
  const [width, setWidth] = useState<number | null>(null);
  const label = t('book.goToPage');
  // While a page is typed, Escape gives it up wherever the focus went in the book, and the book keeps its keys.
  useEffect(() => (typing ? keys.useEscape(() => {
    setTyping(false);
    return true;
  }) : undefined), [keys, typing]);
  useLayoutEffect(() => {
    if (!typing) return;
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, [typing]);

  if (!typing) {
    return (
      <LabelTooltip label={file ?? label} describe>
        <button type="button" className="asi-book-bar__where" aria-live="polite" onClick={(event) => {
          const { offsetWidth } = event.currentTarget;
          setWidth(offsetWidth > 0 ? offsetWidth : null);
          setValue(numbers.label(viewer.page));
          setTyping(true);
        }}>{text}</button>
      </LabelTooltip>
    );
  }
  const go = (): void => {
    const page = numbers.pageOf(value);
    if (page !== null && page < pageCount) dispatch({ type: 'goto', page, pageCount });
    setTyping(false);
  };
  return (
    <input
      ref={field}
      type="text"
      inputMode="numeric"
      className="asi-book-bar__where asi-book-bar__page-field"
      aria-label={label}
      spellCheck={false}
      style={width === null ? undefined : { width }}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => setTyping(false)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') go();
        else if (event.key === 'Escape') setTyping(false);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
}
