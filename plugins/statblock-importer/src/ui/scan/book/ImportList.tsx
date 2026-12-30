import React, { useMemo, useRef } from 'react';
import { formatDay, t } from '../../../i18n';
import type { BookDraft } from '../../../scanJob/book/bookDraft';
import { importList, itemKey, type ListedItem } from '../../../scanJob/book/importList';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { TooltipProvider } from '../../common/primitives';
import { SCROLL_AREA } from '../../kit/scrollArea';
import { usePageCount, usePanel } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { BookSaved } from './BookSaved';
import { CropToken, TokenRingPicture } from './CropToken';
import { ImportRow, StatblockArt, type RowAct } from './ImportRow';
import { ListHead } from './ListHead';
import { useChecks } from './useChecks';
import { useMissing } from './useMissing';
import { HEAD_HEIGHT, useListRows, type ListRow } from './useListRows';

/** A row's height: a token's art and the row's padding (`_scan-list.scss`). */
const ROW_HEIGHT = 64;

const idOf = (item: ListedItem): string => (item.kind === 'statblock' ? item.statblock.id : item.token.id);

function rowsOf(draft: BookDraft): ListRow<ListedItem>[] {
  const { waiting, done } = importList(draft);
  const row = (item: ListedItem): ListRow<ListedItem> => ({ kind: 'item', key: itemKey(item.kind, idOf(item)), size: ROW_HEIGHT, item });
  const head = (key: string, says: string): ListRow<ListedItem> => ({ kind: 'head', key, size: HEAD_HEIGHT, says });
  return [
    ...(waiting.length > 0 ? [head('waiting', t('list.toImport')), ...waiting.map(row)] : []),
    ...(done.length > 0 ? [head('done', t('list.imported')), ...done.map(row)] : []),
  ];
}

/**
 * The strip as the book's import list: what the last import did, while it has just ended, then the statblocks and tokens
 * the next one takes, then those earlier ones took. A statblock opens in the strip with the pages left as they are, so
 * art for it can be picked from any of them.
 */
export function ImportList({ onUndo }: { readonly onUndo: () => void }): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const work = useBookWork();
  const draft = useDraft();
  const { app } = usePanel();
  const pageCount = usePageCount();
  const { items } = useChecks();
  const missing = useMissing();
  const ended = useExtractionState((state) => state.step === 'saved' && state.summary !== null);
  const scroller = useRef<HTMLDivElement>(null);
  const list = useMemo(() => rowsOf(draft), [draft]);
  const done = useMemo(() => new Set(importList(draft).done), [draft]);
  const rows = useListRows(list, scroller);
  const inView = shownPages(viewer, pageCount);

  const drawRow = (item: ListedItem, top: number): React.JSX.Element => {
    const id = idOf(item);
    const imported = done.has(item);
    const page = item.kind === 'statblock' ? item.statblock.page : item.token.crop.page;
    // The note still has what was imported: one renamed since and taken off the list goes by the name it has there.
    const written = imported && item.kind === 'statblock' && item.held ? draft.saved.find((file) => file.of.kind === 'note' && file.of.id === id)?.base?.name : undefined;
    const name = (typeof written === 'string' ? written : item.kind === 'statblock' ? statblockName(item.statblock) : item.token.name.trim()) || t(item.kind === 'statblock' ? 'scan.unnamed' : 'book.token.unnamed');
    const goThere = (): void => {
      dispatch({ type: 'goto', page, pageCount, ...(item.kind === 'statblock' ? { show: id } : {}) });
      // The list stays, for the next of it.
      dispatch({ type: 'side', side: 'list' });
    };
    /** A token is shown on its page, and among the tokens, where it is named and mended. */
    const showToken = (): void => {
      dispatch({ type: 'mode', mode: 'tokens' });
      dispatch({ type: 'tokenList', list: 'all' });
      dispatch({ type: 'goto', page, pageCount });
    };
    const note = item.kind === 'statblock' ? draft.saved.find((file) => file.of.kind === 'note' && file.of.id === id)?.path : undefined;
    const lacks = imported ? missing(item.kind, id) : null;
    const held = item.kind === 'statblock' && item.held;
    const left = item.kind === 'statblock' && !imported ? items.filter((check) => check.statblockId === id).length : 0;
    const told = imported ? [...(item.at === null ? [] : [formatDay(item.at)]), ...(held ? [t('list.held')] : []), ...(lacks === 'deleted' ? [t('list.deleted')] : [])] : [
      ...(draft.imported[itemKey(item.kind, id)] ? [t('list.update')] : []),
      ...(left > 0 ? [t('book.toCheck', { count: left })] : []),
    ];
    const acts: RowAct[] = imported ? [
      ...(note === undefined || app.vault.getAbstractFileByPath(note) === null ? [] : [{ icon: 'note', label: t('list.openNote'), run: () => void app.workspace.openLinkText(note, '', 'tab') } as const]),
      // What the user has is theirs to copy or move: only what is missing is offered again, and a change held back.
      ...(lacks !== null ? [{ icon: 'again', label: t('list.again'), run: () => work.book.edit({ type: 'again', kind: item.kind, id }) } as const] : []),
      ...(lacks === null && held ? [{ icon: 'on', label: t('list.putOn'), run: () => work.book.edit({ type: 'toggle', id }) } as const] : []),
    ] : [{
      icon: 'off',
      label: t(item.kind === 'statblock' ? 'list.takeOff' : 'book.token.remove'),
      run: () => work.book.edit(item.kind === 'statblock' ? { type: 'toggle', id } : { type: 'removeToken', id }),
    }];
    return (
      <ImportRow
        key={itemKey(item.kind, id)}
        name={name}
        open={t('list.open', { name })}
        onOpen={item.kind === 'statblock' ? () => dispatch({ type: 'pin', id }) : showToken}
        page={page}
        onPage={inView.includes(page) ? null : goThere}
        told={told}
        art={item.kind === 'token'
          ? <CropToken token={item.token} label={name} />
          : <StatblockArt statblock={item.statblock} drawn={item.worn} made={imported ? draft.library.find(({ of }) => of.kind === 'art' && of.id === id)?.imagePath ?? null : null} name={name} onPick={imported ? null : () => dispatch({ type: 'pickArt', statblockId: id })} />}
        acts={acts}
        top={top}
        done={imported}
      />
    );
  };

  return (
    <TooltipProvider delayDuration={300}>
      <TokenRingPicture className="asi-token-ring-picture">
        {ended && <BookSaved onUndo={onUndo} />}
        {!ended && list[0]?.key !== 'waiting' && <p className="asi-muted asi-import-list__empty">{t('list.empty')}</p>}
        <div ref={scroller} className={`asi-book-strip__scroller asi-import-list ${SCROLL_AREA}`}>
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
