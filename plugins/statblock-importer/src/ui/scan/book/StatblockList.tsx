import React, { useMemo, useRef } from 'react';
import { formatDay, t } from '../../../i18n';
import type { BookDraft } from '../../../scanJob/book/bookDraft';
import { importList, itemKey, type ListedItem } from '../../../scanJob/book/importList';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { TooltipProvider } from '../../common/primitives';
import { SCROLL_AREA } from '../../kit/scrollArea';
import { usePageCount, usePanel } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import { useBookWork } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { TokenRingPicture } from './CropToken';
import { ImportRow, StatblockArt, type RowAct } from './ImportRow';
import { ListHead } from './ListHead';
import { useChecks } from './useChecks';
import { useKeptScroll } from './useKeptScroll';
import { HEAD_HEIGHT, useListRows, type ListRow } from './useListRows';
import { useMissing } from './useMissing';

/** A row's height: a token's art and the row's padding (`_scan-list.scss`). */
const ROW_HEIGHT = 64;

type Listed = Extract<ListedItem, { readonly kind: 'statblock' }>;

const statblocksOf = (items: readonly ListedItem[]): Listed[] => items.filter((item): item is Listed => item.kind === 'statblock');

function rowsOf(draft: BookDraft): ListRow<Listed>[] {
  const list = importList(draft);
  const [waiting, done] = [statblocksOf(list.waiting), statblocksOf(list.done)];
  const row = (item: Listed): ListRow<Listed> => ({ kind: 'item', key: itemKey('statblock', item.statblock.id), size: ROW_HEIGHT, item });
  const head = (key: string, says: string): ListRow<Listed> => ({ kind: 'head', key, size: HEAD_HEIGHT, says });
  return [
    ...(waiting.length > 0 ? [head('waiting', t('list.toImport')), ...waiting.map(row)] : []),
    ...(done.length > 0 ? [head('done', t('list.imported')), ...done.map(row)] : []),
  ];
}

/**
 * The book's statblocks as one list: those the next import takes, then those earlier ones took. One opens in the strip
 * with the pages left as they are, so art for it can be picked from any of them.
 */
export function StatblockList(): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const work = useBookWork();
  const draft = useDraft();
  const { app } = usePanel();
  const pageCount = usePageCount();
  const { items } = useChecks();
  const missing = useMissing();
  // A book read by its own print has none until the user boxes the first.
  const nothingYet = draft.schema !== undefined && draft.statblocks.length === 0;
  const scroller = useRef<HTMLDivElement>(null);
  const list = useMemo(() => rowsOf(draft), [draft]);
  const done = useMemo(() => new Set(importList(draft).done), [draft]);
  const rows = useListRows(list, scroller);
  useKeptScroll(scroller, 'statblocks');
  const inView = shownPages(viewer, pageCount);

  const drawRow = (item: Listed, top: number): React.JSX.Element => {
    const { statblock, held, worn, at } = item;
    const { id, page } = statblock;
    const imported = done.has(item);
    const note = draft.saved.find((file) => file.of.kind === 'note' && file.of.id === id);
    // The note still has what was imported: one renamed since and taken off the list goes by the name it has there.
    const written = imported && held ? note?.base?.name : undefined;
    const name = (typeof written === 'string' ? written : statblockName(statblock)) || t('scan.unnamed');
    const lacks = imported ? missing('statblock', id) : null;
    const left = imported ? 0 : items.filter((check) => check.statblockId === id).length;
    const told = imported ? [...(at === null ? [] : [formatDay(at)]), ...(held ? [t('list.held')] : []), ...(lacks === 'deleted' ? [t('list.deleted')] : [])] : [
      ...(draft.imported[itemKey('statblock', id)] ? [t('list.update')] : []),
      ...(left > 0 ? [t('book.toCheck', { count: left })] : []),
    ];
    const acts: RowAct[] = imported ? [
      ...(note === undefined || app.vault.getAbstractFileByPath(note.path) === null ? [] : [{ icon: 'note', label: t('list.openNote'), run: () => void app.workspace.openLinkText(note.path, '', 'tab') } as const]),
      // What the user has is theirs to copy or move: only what is missing is offered again, and a change held back.
      ...(lacks !== null ? [{ icon: 'again', label: t('list.again'), run: () => work.book.edit({ type: 'again', kind: 'statblock', id }) } as const] : []),
      ...(lacks === null && held ? [{ icon: 'on', label: t('list.putOn'), run: () => work.book.edit({ type: 'toggle', id }) } as const] : []),
    ] : [{ icon: 'off', label: t('list.takeOff'), run: () => work.book.edit({ type: 'toggle', id }) }];
    return (
      <ImportRow
        key={itemKey('statblock', id)}
        item={itemKey('statblock', id)}
        name={name}
        open={t('list.open', { name })}
        onOpen={() => dispatch({ type: 'open', id })}
        onPoint={(over) => dispatch({ type: 'hover', id: over ? id : null })}
        page={page}
        onPage={inView.includes(page) ? null : () => dispatch({ type: 'goto', page, pageCount })}
        told={told}
        art={<StatblockArt statblock={statblock} drawn={worn} made={imported ? draft.library.find(({ of }) => of.kind === 'art' && of.id === id)?.imagePath ?? null : null} name={name} onPick={imported ? null : () => dispatch({ type: 'pickArt', statblockId: id })} />}
        acts={acts}
        top={top}
        done={imported}
      />
    );
  };

  return (
    <TooltipProvider delayDuration={300}>
      <TokenRingPicture className="asi-token-ring-picture">
        <div ref={scroller} className={`asi-book-strip__scroller asi-import-list ${SCROLL_AREA}`}>
          {list[0]?.key !== 'waiting' && <p className="asi-muted asi-import-list__empty">{t(nothingYet ? 'print.boxFirst' : 'list.empty')}</p>}
          {list.length > 0 && (
            <div className="asi-token-list__track" style={{ height: rows.getTotalSize() }}>
              {rows.getVirtualItems().map(({ index, start, key }) => {
                const row = list[index];
                if (!row) return null;
                return row.kind === 'head' ? <ListHead key={key} says={row.says} top={start} /> : drawRow(row.item, start);
              })}
            </div>
          )}
        </div>
      </TokenRingPicture>
    </TooltipProvider>
  );
}
