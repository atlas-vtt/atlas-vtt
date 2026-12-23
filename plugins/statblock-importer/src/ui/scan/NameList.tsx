import React, { useEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { t } from '../../i18n';
import { statblockName, type ReadStatblock } from '../../scanJob/scanJobTypes';

/** A name's row with the gap to the next. */
const ROW_PITCH = 28;
/** The list follows new names while it is scrolled to within this distance of its end. */
const FOLLOW_WITHIN = ROW_PITCH * 2;

/**
 * The statblocks read so far, by name and page, in the order of the book. Only the rows in view are
 * mounted; the list keeps to its end as names arrive, unless the user scrolled away from it.
 */
export function NameList({ statblocks }: { statblocks: readonly ReadStatblock[] }): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const rows = useVirtualizer({
    count: statblocks.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_PITCH,
    overscan: 8,
    getItemKey: (index) => statblocks[index]?.id ?? index,
  });
  useEffect(() => {
    if (following.current && statblocks.length > 0) rows.scrollToIndex(statblocks.length - 1, { align: 'end' });
  }, [statblocks.length, rows]);
  return (
    <div
      ref={scroller}
      className="asi-scan-names"
      onScroll={(event) => {
        const element = event.currentTarget;
        following.current = element.scrollHeight - element.scrollTop - element.clientHeight <= FOLLOW_WITHIN;
      }}
    >
      <ol className="asi-scan-names__track" aria-label={t('scan.names')} style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((row) => {
          const statblock = statblocks[row.index];
          if (!statblock) return null;
          return (
            <li key={row.key} className="asi-scan-names__row" style={{ top: row.start }}>
              <span className="asi-scan-names__name">{statblockName(statblock) ?? t('scan.unnamed')}</span>
              <span className="asi-scan-names__page">{t('review.page', { page: statblock.page + 1 })}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
