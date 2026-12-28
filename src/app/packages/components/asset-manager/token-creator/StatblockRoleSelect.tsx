import React, { useId, useRef } from 'react';
import { Select, type SelectOption } from '../../primitives/Select';
import { LabelTooltip } from '../../primitives/tooltip';
import type { StatblockRow } from './useStatblockRow';
import { t } from '../../../../i18n';

/** The Select's value for tokens without a statblock. */
const NONE = '';

/**
 * The rail's Statblocks row (§7.3): the role every new token's statblock
 * gets, or none. Tokens staged from a statblock keep the one they link.
 */
export function StatblockRoleSelect({ row }: { row: StatblockRow }): React.JSX.Element {
  const labelId = useId();
  const field = useRef<HTMLDivElement>(null);
  const options: SelectOption<string>[] = [
    { value: NONE, label: t('common.none') },
    ...row.choices.map((choice) => ({
      value: choice.roleId,
      label: choice.name,
      ...(choice.templateName && choice.templateName !== choice.name ? { detail: choice.templateName } : {}),
    })),
  ];
  return (
    <LabelTooltip label={t('creator.statblocksTooltip')} describe multiline side="right" opensWhen={() => !field.current?.querySelector('[aria-expanded="true"]')}>
      <div ref={field} role="group" aria-labelledby={labelId} className="atlas-token-creator__field">
        <div id={labelId} className="atlas-token-creator__label">{t('creator.statblocks')}</div>
        <Select value={row.roleId ?? NONE} options={options} onChange={(value) => row.setRoleId(value === NONE ? null : value)} labelledBy={labelId} />
      </div>
    </LabelTooltip>
  );
}
