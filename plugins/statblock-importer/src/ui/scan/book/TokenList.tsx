import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../../i18n';
import { itemKey, tokenStatus } from '../../../scanJob/book/importList';
import { tokenGrid, type GridToken } from '../../../scanJob/book/tokenGrid';
import { TooltipProvider } from '../../common/primitives';
import { SCROLL_AREA } from '../../kit/scrollArea';
import { useBookWork } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { TokenRingPicture } from './CropToken';
import { ListHead } from './ListHead';
import { EmptyTokens, TokenCell } from './TokenCell';
import { useColumns } from './useColumns';
import { useKeptScroll } from './useKeptScroll';
import { HEAD_HEIGHT, useListRows, type ListRow } from './useListRows';
import { useMissing } from './useMissing';

/** A cell's height: the token, three lines of its name, and the room around them (`_scan-art.scss`). */
const CELL_HEIGHT = 148;

type Cells = readonly GridToken[];

/** The tokens still to import over those imported, each under a head once there are any of these, `columns` in a row. */
function sections(waiting: Cells, done: Cells, columns: number): ListRow<Cells>[] {
  const rows = (tokens: Cells, of: string): ListRow<Cells>[] => Array.from({ length: Math.ceil(tokens.length / columns) }, (_, at) => ({ kind: 'item', key: `${of}:${at}`, size: CELL_HEIGHT, item: tokens.slice(at * columns, (at + 1) * columns) }));
  if (done.length === 0) return rows(waiting, 'waiting');
  return [
    ...(waiting.length > 0 ? [{ kind: 'head', key: 'waiting', size: HEAD_HEIGHT, says: t('list.toImport') } as const, ...rows(waiting, 'waiting')] : []),
    { kind: 'head', key: 'done', size: HEAD_HEIGHT, says: t('list.imported') },
    ...rows(done, 'done'),
  ];
}

/**
 * The book's tokens as a grid, as many across as the strip has room for, in the order of their pages, those imported
 * under those still to import; `art`: with those an import makes of statblocks' art. Each is named where it stands, and
 * opens in the strip. Only rows near the viewport mount, so books with hundreds of tokens render and scroll in constant
 * time.
 */
export function TokenList({ art = false }: { readonly art?: boolean }): React.JSX.Element {
  const { dispatch } = useBookView();
  const work = useBookWork();
  const draft = useDraft();
  const scroller = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const columns = useColumns(track);
  const grid = tokenGrid(draft, art);
  // The token being named keeps its section until the typing ends: moved, it would lose the focus.
  const [naming, setNaming] = useState<{ readonly id: string; readonly done: boolean } | null>(null);
  const { waiting, done } = useMemo(() => {
    const held = (each: GridToken): boolean => each.kind === 'token' && each.token.id === naming?.id;
    const [from, to] = naming?.done ? [grid.waiting, grid.done] : [grid.done, grid.waiting];
    const moved = from.find(held);
    if (!moved) return grid;
    // In its place among them, where it stood before the typing began.
    const place = new Map(grid.order.map((key, at) => [key, at]));
    const [without, withIt] = [from.filter((each) => each !== moved), [...to, moved].sort((a, b) => (place.get(a.key) ?? 0) - (place.get(b.key) ?? 0))];
    return naming?.done ? { waiting: without, done: withIt } : { waiting: withIt, done: without };
  }, [grid, naming]);
  const list = useMemo(() => sections(waiting, done, columns), [waiting, done, columns]);
  const isDone = useMemo(() => new Set(done), [done]);
  const missing = useMissing();
  const rows = useListRows(list, scroller);
  useKeptScroll(scroller, 'tokens', columns);
  // A token drawn is scrolled into view, where its figure lands.
  const drawn = useRef(draft.tokens.length);
  const newest = draft.tokens.at(-1)?.id;
  useEffect(() => {
    const added = draft.tokens.length > drawn.current;
    drawn.current = draft.tokens.length;
    if (!added) return;
    const at = list.findIndex((row) => row.kind === 'item' && row.item.some((each) => each.kind === 'token' && each.token.id === newest));
    if (at >= 0) rows.scrollToIndex(at);
  });

  const onOpen = useCallback((key: string): void => dispatch({ type: 'openToken', key }), [dispatch]);
  const onRename = useCallback((id: string, name: string, statblock?: string): void => work.book.edit({ type: 'renameToken', id, name, ...(statblock === undefined ? {} : { statblock }) }), [work]);
  const onNaming = useCallback((id: string | null): void => {
    const now = work.store.getState().draft;
    const token = now?.tokens.find((each) => each.id === id);
    setNaming(now && token ? { id: token.id, done: tokenStatus(now, token) === 'imported' } : null);
  }, [work]);
  const onAgain = useCallback((id: string): void => work.book.edit({ type: 'again', kind: 'token', id }), [work]);
  const onRemove = useCallback((id: string): void => work.book.edit({ type: 'removeToken', id }), [work]);
  const empty = waiting.length + done.length === 0;

  return (
    <TooltipProvider delayDuration={300}>
      <TokenRingPicture className="asi-token-ring-picture">
        <div ref={scroller} className={`asi-book-strip__scroller asi-token-list ${SCROLL_AREA}`}>
          {empty && <EmptyTokens />}
          <div ref={track} className="asi-token-list__track" style={{ height: empty ? 0 : rows.getTotalSize() }}>
            {rows.getVirtualItems().flatMap(({ index, start, key }) => {
              const row = list[index];
              if (!row) return [];
              if (row.kind === 'head') return [<ListHead key={key} says={row.says} top={start} />];
              return row.item.map((each, column) => (
                <TokenCell
                  key={each.key}
                  of={each}
                  done={isDone.has(each)}
                  missing={isDone.has(each) && each.key === itemKey('token', each.kind === 'token' ? each.token.id : '') ? missing('token', each.kind === 'token' ? each.token.id : '') : null}
                  column={column}
                  columns={columns}
                  top={start}
                  onOpen={onOpen}
                  onRename={onRename}
                  onNaming={onNaming}
                  onRemove={onRemove}
                  onAgain={onAgain}
                />
              ));
            })}
          </div>
        </div>
      </TokenRingPicture>
    </TooltipProvider>
  );
}
