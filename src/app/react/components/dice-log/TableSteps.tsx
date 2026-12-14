import React from 'react';
import { t } from '../../../i18n';
import { TABLE_ROLL_LIMITS } from '../../../tools/tableRolls/rollTableFormula';
import type { DiceRollResult } from '../../../types/diceTypes';
import type { TableRollStep } from '../../../types/tableRollTypes';

function stepText(step: TableRollStep): string {
  const values = { total: step.total, table: step.table, row: step.row, value: step.value };
  if (step.missing) return t('dice.tableStepMissing', values);
  if (step.text === undefined) return t('dice.tableStep', values);
  if (step.text.startsWith('=')) return t('dice.tableStepFormula', { ...values, text: step.text });
  return t('dice.tableStepText', { ...values, text: step.text });
}

/** A table roll's rolls on its tables, one line each, indented as deep as the formula cells that rolled them. */
export function TableSteps({ result }: { result: Pick<DiceRollResult, 'tableSteps' | 'tableStopped'> }): React.ReactElement | null {
  const steps = result.tableSteps;
  if (!steps || steps.length === 0) return null;
  return (
    <ol className="dice-log-entry__table-steps">
      {steps.map((step, i) => (
        <li key={i} className="dice-log-entry__table-step" style={{ '--atlas-table-depth': step.depth } as React.CSSProperties}>
          {step.crit && <span className="dice-log-entry__table-crit">{t('dice.tableCrit')}</span>}
          {stepText(step)}
        </li>
      ))}
      {result.tableStopped && (
        <li className="dice-log-entry__table-step dice-log-entry__table-step--stopped">
          {result.tableStopped === 'depth'
            ? t('dice.tableStoppedDepth', { limit: TABLE_ROLL_LIMITS.depth })
            : t('dice.tableStoppedRolls', { limit: TABLE_ROLL_LIMITS.rolls })}
        </li>
      )}
    </ol>
  );
}
