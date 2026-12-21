import React, { useMemo, useRef } from 'react';
import { Menu } from 'obsidian';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import { pageDice } from '../../read/pageDice';
import { pageReferences } from '../../read/pageReferences';
import type { ReaderPage } from '../../read/readerTypes';
import { LabelTooltip } from '../common/primitives';
import { showNotice } from '../notice/notices';
import { useAtlas, useBookName, usePanel } from '../panel/PanelContext';
import { usePageNumbers } from './PageNumbersContext';
import { rangeRects, rectsOverlap } from './pageText';
import { placed, type PageSize } from './placed';

interface DiceBox {
  readonly key: string;
  readonly rect: Rect;
  readonly formula: string;
}

/** Pointer movement beyond this distance (px) counts as a drag rather than a click to roll. */
const DRAG_THRESHOLD = 4;

/**
 * Click-to-roll overlays for the rolls in a page's text (`pageDice`): rendered only while Atlas exposes its dice roller,
 * skipped where a PDF link or active page reference already claims the text, marked by a faint underline, click to roll,
 * and right-click menu for advantage or disadvantage. A roll goes with the book's collection, whose dice a bare bonus
 * rolls with. A roll Atlas refuses says so.
 */
export function PageDiceLinks({ data, pageIndex, page }: { data: ReaderPage; pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const dice = useAtlas()?.dice ?? null;
  const bookTitle = useBookName();
  const { collectionId } = usePanel();
  const numbers = usePageNumbers();
  const press = useRef<{ readonly x: number; readonly y: number; readonly hadSelection: boolean } | null>(null);

  const boxes = useMemo((): DiceBox[] => {
    if (!dice) return [];
    const activeRefs = numbers.source === 'file'
      ? []
      : pageReferences(data.lines).filter((ref) => {
        const target = numbers.printedPage(ref.number);
        return target !== null && target !== pageIndex;
      });
    return pageDice(data.lines, dice.rolls).flatMap((hit) => {
      if (activeRefs.some((ref) => hit.from < ref.to && hit.to > ref.from)) return [];
      const rects = rangeRects(data, hit.from, hit.to);
      if (rects.length === 0) return [];
      if (rects.some((rect) => data.links.some((link) => rectsOverlap(rect, link.rect, 0)))) return [];
      return rects.map((rect, at) => ({ key: `${hit.from}:${at}`, rect, formula: hit.formula }));
    });
  }, [dice, data, numbers, pageIndex]);

  if (!dice || boxes.length === 0) return null;

  const rollWith = (formula: string, doc: Document, advantage?: 'advantage' | 'disadvantage'): void => {
    const collection = collectionId();
    const rolled = dice.roll(formula, {
      ...(bookTitle && { label: bookTitle }),
      ...(collection && { collectionId: collection }),
      ...(advantage && { advantage }),
      document: doc,
    });
    if (!rolled) showNotice(t('reader.dice.failed', { formula }));
  };

  return (
    <>
      {boxes.map((box) => {
        const label = t('reader.dice.roll', { formula: box.formula });
        return (
          <LabelTooltip key={box.key} label={label}>
            <button
              type="button"
              className="asi-reader-link asi-reader-dice"
              data-dice-formula={box.formula}
              style={placed(box.rect, page)}
              aria-label={label}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                const selection = event.currentTarget.ownerDocument.getSelection();
                press.current = { x: event.clientX, y: event.clientY, hadSelection: Boolean(selection && !selection.isCollapsed) };
              }}
              onClick={(event) => {
                const start = press.current;
                press.current = null;
                const doc = event.currentTarget.ownerDocument;
                const selection = doc.getSelection();
                const hasNewSelection = Boolean(selection && !selection.isCollapsed && !start?.hadSelection);
                const dragged = start !== null && event.detail > 0 && Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRAG_THRESHOLD;
                if (dragged || hasNewSelection) return;
                rollWith(box.formula, doc);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const doc = event.currentTarget.ownerDocument;
                const menu = new Menu();
                menu.addItem((item) => item.setTitle(label).setIcon('dices').onClick(() => rollWith(box.formula, doc)));
                menu.addItem((item) => item.setTitle(t('reader.dice.advantage')).setIcon('chevrons-up').onClick(() => rollWith(box.formula, doc, 'advantage')));
                menu.addItem((item) => item.setTitle(t('reader.dice.disadvantage')).setIcon('chevrons-down').onClick(() => rollWith(box.formula, doc, 'disadvantage')));
                menu.showAtMouseEvent(event.nativeEvent);
              }}
            />
          </LabelTooltip>
        );
      })}
    </>
  );
}
