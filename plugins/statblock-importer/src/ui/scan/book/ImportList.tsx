import React, { useMemo, useRef } from 'react';
import { formatDay, t } from '../../../i18n';
import type { BookDraft, DraftStatblock, DraftToken } from '../../../scanJob/book/bookDraft';
import { importList, itemKey } from '../../../scanJob/book/importList';
import { drawnTokens } from '../../../scanJob/book/statblockTokens';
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
import { HEAD_HEIGHT, useListRows, type ListRow } from './useListRows';

/** A row's height: a token's art and the row's padding (`_scan-list.scss`). */
const ROW_HEIGHT = 64;

type Listed =
  | { readonly kind: 'statblock'; readonly statblock: DraftStatblock; readonly drawn: DraftToken | null; readonly done: { readonly at: number | null } | null }
  | { readonly kind: 'token'; readonly token: DraftToken; readonly done: { readonly at: number | null } | null };

const item = (listed: Listed): ListRow<Listed> => ({ kind: 'item', key: itemKey(listed.kind, listed.kind === 'statblock' ? listed.statblock.id : listed.token.id), size: ROW_HEIGHT, item: listed });
const head = (key: string, says: string): ListRow<Listed> => ({ kind: 'head', key, size: HEAD_HEIGHT, says });

/** What waits, then what was imported, the last first; the token drawn for a statblock shows as that statblock's art, not beside it. */
function listed(draft: BookDraft): ListRow<Listed>[] {
  const { statblocks, tokens, done } = importList(draft);
  const drawn = drawnTokens(draft);
  const worn = new Set([...statblocks, ...done.flatMap((each) => (each.kind === 'statblock' ? [each.statblock] : []))].flatMap(({ id }) => drawn.get(id) ?? []));
  const waiting: Listed[] = [
    ...statblocks.map((statblock): Listed => ({ kind: 'statblock', statblock, drawn: drawn.get(statblock.id) ?? null, done: null })),
    ...tokens.filter((token) => !worn.has(token)).map((token): Listed => ({ kind: 'token', token, done: null })),
  ];
  const before = done.flatMap((each): Listed[] => (each.kind === 'statblock'
    ? [{ kind: 'statblock', statblock: each.statblock, drawn: drawn.get(each.statblock.id) ?? null, done: { at: each.at } }]
    : worn.has(each.token) ? [] : [{ kind: 'token', token: each.token, done: { at: each.at } }]));
  return [
    ...(waiting.length > 0 ? [head('waiting', t('list.toImport')), ...waiting.map(item)] : []),
    ...(before.length > 0 ? [head('done', t('list.imported')), ...before.map(item)] : []),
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
  const ended = useExtractionState((state) => state.step === 'saved' && state.summary !== null);
  const scroller = useRef<HTMLDivElement>(null);
  const list = useMemo(() => listed(draft), [draft]);
  const rows = useListRows(list, scroller);
  const inView = shownPages(viewer, pageCount);

  const drawRow = (each: Listed, top: number): React.JSX.Element => {
    const { id } = each.kind === 'statblock' ? each.statblock : each.token;
    const page = each.kind === 'statblock' ? each.statblock.page : each.token.crop.page;
    const name = (each.kind === 'statblock' ? statblockName(each.statblock) : each.token.name.trim()) || t(each.kind === 'statblock' ? 'scan.unnamed' : 'book.token.unnamed');
    const goThere = (): void => {
      dispatch({ type: 'goto', page, pageCount, ...(each.kind === 'statblock' ? { show: id } : {}) });
      // The list stays, for the next of it.
      dispatch({ type: 'side', side: 'list' });
    };
    const note = each.kind === 'statblock' ? draft.saved.find((file) => file.of.kind === 'note' && file.of.id === id)?.path : undefined;
    const left = each.kind === 'statblock' && !each.done ? items.filter((check) => check.statblockId === id).length : 0;
    const told = each.done ? (each.done.at === null ? [] : [formatDay(each.done.at)]) : [
      ...(draft.imported[itemKey(each.kind, id)] ? [t('list.update')] : []),
      ...(left > 0 ? [t('book.toCheck', { count: left })] : []),
    ];
    const acts: RowAct[] = each.done ? [
      ...(note === undefined ? [] : [{ icon: 'note', label: t('list.openNote'), run: () => void app.workspace.openLinkText(note, '', 'tab') } as const]),
      { icon: 'again', label: t('list.again'), run: () => work.book.edit({ type: 'again', kind: each.kind, id }) },
    ] : [{
      icon: 'off',
      label: t(each.kind === 'statblock' ? 'list.takeOff' : 'book.token.remove'),
      run: () => work.book.edit(each.kind === 'statblock' ? { type: 'toggle', id } : { type: 'removeToken', id }),
    }];
    return (
      <ImportRow
        key={itemKey(each.kind, id)}
        name={name}
        open={t('list.open', { name })}
        onOpen={each.kind === 'statblock' ? () => dispatch({ type: 'pin', id }) : goThere}
        page={page}
        onPage={inView.includes(page) ? null : goThere}
        told={told}
        art={each.kind === 'token'
          ? <CropToken token={each.token} label={name} />
          : <StatblockArt statblock={each.statblock} drawn={each.drawn} made={each.done ? draft.library.find(({ of }) => of.kind === 'art' && of.id === id)?.imagePath ?? null : null} name={name} onPick={each.done ? null : () => dispatch({ type: 'pickArt', statblockId: id })} />}
        acts={acts}
        top={top}
        done={each.done !== null}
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
