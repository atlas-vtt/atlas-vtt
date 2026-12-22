import React from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Button } from '../../../../packages/components/primitives/button';
import { LabelTooltip } from '../../../../packages/components/primitives/tooltip';
import { isLootBaseLoaded, isLootBaseUnreadable, lootBaseItemCount, needsBases, type LootBase } from '../../../../loot/LootBaseReader';
import { baseName } from '../../../../utils/pathUtils';
import { t } from '../../../../i18n';

/** What the notes of a base are. */
type Holds = 'items' | 'abilities';

function baseSummary(base: LootBase | undefined, holds: Holds): string {
  if (!base || !isLootBaseLoaded(base)) return t('csm.loot.reading');
  if (base.missing) return t('csm.loot.notFound');
  if (needsBases(base)) return t('csm.loot.basesOff');
  if (isLootBaseUnreadable(base)) return t('loot.unreadable');
  if (base.views.length === 0) return t('csm.loot.noViews');
  const count = lootBaseItemCount(base);
  return `${t('csm.loot.views', { count: base.views.length })} · ${holds === 'items' ? t('loot.items', { count }) : t('csm.abilities.count', { count })}`;
}

interface BaseSourceRowProps {
  path: string;
  /** As read; undefined until it is. */
  base: LootBase | undefined;
  holds?: Holds;
  onRemove: () => void;
}

/** A base the collection reads: one it rolls loot on, each of whose views is an Items table, or one of ready abilities. */
export function BaseSourceRow({ path, base, holds = 'items', onRemove }: BaseSourceRowProps): React.ReactElement {
  const problem = base !== undefined && (base.missing || base.views.length === 0 || needsBases(base) || isLootBaseUnreadable(base));
  return (
    <div className="atlas-rt-row">
      <div className="atlas-rt-row__head">
        <span className="atlas-rt-row__toggle atlas-rt-row__toggle--static">
          <span className="atlas-rt-row__name">{base?.name ?? baseName(path).replace(/\.base$/i, '')}</span>
          <span className={problem ? 'atlas-tables-chip atlas-tables-chip--problem' : 'atlas-tables-row__fact'}>
            {problem && <AlertTriangle />}
            {baseSummary(base, holds)}
          </span>
        </span>
        <span className="atlas-rt-row__kind">{holds === 'items' ? t('tables.kind.items') : t('csm.abilities.kind')}</span>
        <LabelTooltip label={holds === 'items' ? t('csm.loot.removeBase') : t('csm.abilities.removeBase')}>
          <Button variant="ghost" size="icon" className="atlas-rt-row__remove" onClick={onRemove}>
            <Trash2 />
          </Button>
        </LabelTooltip>
      </div>
    </div>
  );
}
