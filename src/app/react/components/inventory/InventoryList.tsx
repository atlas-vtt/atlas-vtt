import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownWideNarrow, Search } from 'lucide-react';
import { TooltipProvider } from '../../../packages/components/primitives/tooltip';
import { t } from '../../../i18n';
import { ItemGlyph } from './ItemGlyph';
import { kindGlyph } from './itemGlyphs';
import { SectionHeading } from './SectionHeading';
import { ItemRow, type ItemRowActions } from './ItemRow';
import { foundRows, kindsOf, orderedRows, type HeldStack, type InventoryRow, type RowOrder } from './inventoryRows';
import './item-list.scss';

interface InventoryListProps extends ItemRowActions {
  readonly rows: readonly InventoryRow[];
  readonly headingId: string;
  /** The way to add an item, beside the search; an item added calls `showAll`, or a filter could hide it. */
  readonly add: (showAll: () => void) => React.ReactNode;
}

/** The kinds of items there are, each a filter with its picture; a kind the search finds nothing of stays, and says 0. */
function KindFilter({ kinds, all, chosen, onChoose }: { readonly kinds: ReturnType<typeof kindsOf>; readonly all: number; readonly chosen: string | null; readonly onChoose: (kind: string | null) => void }): React.JSX.Element {
  const chip = (kind: string | null, label: string, count: number): React.JSX.Element => (
    <button key={label} type="button" className="atlas-inventory-kinds__kind" aria-pressed={kind === chosen} onClick={() => onChoose(kind)}>
      {kind !== null && <ItemGlyph name={kindGlyph(kind)} />}
      {label}
      <span className="atlas-inventory-kinds__count">{count}</span>
    </button>
  );
  return (
    <div className="atlas-inventory-kinds" role="group" aria-label={t('inventory.filter')}>
      {chip(null, t('inventory.all'), all)}
      {kinds.map(({ kind, count }) => chip(kind, kind, count))}
    </div>
  );
}

/** What an inventory holds, worn or carried: searched, by kind, and in the order its headings give. */
export function InventoryList({ rows, headingId, add, wear, ...actions }: InventoryListProps): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [order, setOrder] = useState<RowOrder>('name');
  const found = useMemo(() => foundRows(rows, query), [rows, query]);
  const kinds = useMemo(() => kindsOf(rows, found), [rows, found]);
  const choosable = kinds.length > 1;
  // A kind whose last item went holds nothing back any more, nor does one while there is no choice to lift it with; nor do they later.
  const kind = choosable && kinds.some((one) => one.kind === picked) ? picked : null;
  if (picked !== kind) setPicked(kind);
  const shown = useMemo(() => orderedRows(kind === null ? found : found.filter(({ stack }) => stack.item.type === kind), order), [found, kind, order]);
  const ranked = rows.some(({ stack }) => stack.item.rarity !== null);
  const table = useRef<HTMLTableElement>(null);
  /** The item just put on or taken off: its line may be another now, whose mark takes over the focus the old one lost. */
  const moved = useRef<string | null>(null);
  useEffect(() => {
    const row = moved.current === null ? undefined : rows.find(({ stack }) => stack.ids.includes(moved.current ?? ''));
    moved.current = null;
    if (row !== undefined) table.current?.querySelector<HTMLElement>(`[data-item="${row.stack.ids[0]}"] .atlas-inventory-item__mark`)?.focus();
  }, [rows]);
  const wearing = useMemo(() => wear && {
    slots: wear.slots,
    onEquip: (stack: HeldStack, slot: string | null): string | null => (moved.current = wear.onEquip(stack, slot)),
  }, [wear]);
  const showAll = (): void => {
    setQuery('');
    setPicked(null);
  };
  const heading = (by: RowOrder, className: string): React.JSX.Element => (
    <th scope="col" className={className} aria-sort={order === by ? (by === 'name' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="atlas-inventory-list__order" onClick={() => setOrder(by)}>
        {t(`inventory.${by}`)}
        <ArrowDownWideNarrow aria-hidden="true" />
      </button>
    </th>
  );
  return (
    <TooltipProvider delayDuration={400}>
      <SectionHeading id={headingId}>{t('inventory.items')}</SectionHeading>
      <div className="atlas-inventory-tools">
        <label className="atlas-inventory-search">
          <Search aria-hidden="true" />
          <input type="search" value={query} placeholder={t('inventory.search')} aria-label={t('inventory.search')} spellCheck={false} disabled={rows.length === 0} onChange={(event) => setQuery(event.currentTarget.value)} />
        </label>
        {add(showAll)}
      </div>
      {choosable && <KindFilter kinds={kinds} all={found.length} chosen={kind} onChoose={setPicked} />}
      {shown.length === 0 ? (
        <p className="atlas-inventory__empty">{rows.length === 0 ? t('inventory.empty') : t('inventory.nothingFound')}</p>
      ) : (
        <table ref={table} className="atlas-inventory-list" aria-labelledby={headingId}>
          <thead>
            <tr>
              <td colSpan={wear === undefined ? 1 : 2} />
              {heading('name', 'atlas-inventory-item__main')}
              <th scope="col" className="atlas-inventory-item__quantity">{t('inventory.quantity')}</th>
              {ranked && heading('rarity', 'atlas-inventory-item__rarity')}
              <th scope="col" className="atlas-inventory-item__value">{t('inventory.value')}</th>
              <td />
            </tr>
          </thead>
          {shown.map((row) => <ItemRow key={row.stack.ids[0]} row={row} ranked={ranked} wear={wearing} {...actions} />)}
        </table>
      )}
    </TooltipProvider>
  );
}
