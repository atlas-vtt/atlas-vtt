/**
 * CheckRuleField — Whether a bare bonus rolled with the set is the target to
 * roll under, and the rules of that check: its degree of success, automatic
 * ranges, doubles, an exact-target critical and a fumble range. Options that
 * need another show only once it is set. Bands are named in the set's file.
 */

import React, { useId } from 'react';
import { ObsidianMenuDropdown } from '../../ObsidianMenuDropdown';
import { MAX_SET_SIDES } from '../../../../gameSystems/diceSets';
import type { CheckDegree, RollUnderCheck } from '../../../../types/diceSetTypes';
import { formatList, t } from '../../../../i18n';
import { SwitchRow } from '../SwitchRow';
import type { EditPace } from './useLabSet';

type DegreeChoice = 'none' | CheckDegree['kind'];
type Flag = 'doubles' | 'doubleZero' | 'fumbleOnlyOver' | 'exact' | 'lowTargetCrit';
/** Fields of a check to change; undefined takes one away. */
type CheckFields = { [K in Exclude<keyof RollUnderCheck, 'kind'>]?: RollUnderCheck[K] | undefined };

interface CheckRuleFieldProps {
  /** As the draft holds it: a number may be half typed (NaN). */
  check: RollUnderCheck | undefined;
  disabled: boolean;
  /** A switch or choice is written at once, a number once typing rests. */
  onChange: (check: RollUnderCheck | undefined, pace: EditPace) => void;
}

export function CheckRuleField({ check, disabled, onChange }: CheckRuleFieldProps): React.ReactElement {
  const degreeId = useId();
  const change = (fields: CheckFields, pace: EditPace = 'now'): void => {
    if (!check) return;
    const next: CheckFields & Pick<RollUnderCheck, 'kind'> = { ...check, ...fields };
    for (const key of Object.keys(next) as (keyof CheckFields)[]) if (next[key] === undefined) delete next[key];
    // Every key left holds a value, which is what RollUnderCheck asks of its optional fields.
    onChange(next as RollUnderCheck, pace);
  };
  const flag = (key: Flag, label: string, hint: string): React.ReactElement => (
    <SwitchRow label={label} hint={hint} checked={check?.[key] === true} disabled={disabled} onChange={(on) => change({ [key]: on ? true : undefined })} />
  );
  const degree = check?.degree;
  const choices = degreeChoices(degree);

  return (
    <div className="atlas-dice-lab__option-group" data-check="">
      <SwitchRow
        label={t('diceLab.check')}
        hint={t('diceLab.checkHint')}
        checked={check !== undefined}
        disabled={disabled}
        onChange={(on) => onChange(on ? { kind: 'roll-under' } : undefined, 'now')}
      />
      {check && (
        <>
          <div className="atlas-dice-lab__option">
            <span className="atlas-dice-lab__option-label" id={degreeId}>{t('diceLab.checkDegree')}</span>
            <ObsidianMenuDropdown
              className="atlas-setting-dropdown atlas-dice-lab__select atlas-dice-lab__select--wide"
              labelledBy={degreeId}
              value={degree?.kind ?? 'none'}
              options={choices.labels}
              descriptions={choices.hints}
              disabled={disabled}
              onChange={(value) => change({ degree: value === 'none' ? undefined : startOf(value as CheckDegree['kind'], degree) })}
            />
          </div>
          {degree?.kind === 'tens-difference' && (
            <SwitchRow
              label={t('diceLab.checkAutoLevels')}
              hint={t('diceLab.checkAutoLevelsHint')}
              checked={degree.autoLevels === true}
              disabled={disabled}
              onChange={(on) => change({ degree: { kind: 'tens-difference', ...(on && { autoLevels: true as const }) } })}
            />
          )}
          {degree?.kind === 'roll-tens' && (
            <>
              <CheckNumber
                label={t('diceLab.checkLeast')}
                value={degree.least}
                least={0}
                most={10}
                disabled={disabled}
                onChange={(least) => change({ degree: withLevels(degree, { least }) }, 'typing')}
              />
              <CheckNumber
                label={t('diceLab.checkCritLevels')}
                value={degree.critLevels}
                least={1}
                most={10}
                disabled={disabled}
                onChange={(critLevels) => change({ degree: withLevels(degree, { critLevels }) }, 'typing')}
              />
            </>
          )}
          {degree?.kind === 'roll-tens' && (
            <SwitchRow
              label={t('diceLab.checkOverflow')}
              hint={t('diceLab.checkOverflowHint')}
              checked={degree.overflow === true}
              disabled={disabled}
              onChange={(on) => change({ degree: withLevels(degree, { overflow: on ? true : undefined }) })}
            />
          )}
          <CheckNumber label={t('diceLab.checkAutoPass')} value={check.autoPass} least={1} disabled={disabled} onChange={(autoPass) => change({ autoPass }, 'typing')} />
          {check.autoPass !== undefined && flag('lowTargetCrit', t('diceLab.checkLowTargetCrit'), t('diceLab.checkLowTargetCritHint'))}
          <CheckNumber label={t('diceLab.checkAutoFail')} value={check.autoFail} least={1} disabled={disabled} onChange={(autoFail) => change({ autoFail }, 'typing')} />
          {flag('doubles', t('diceLab.checkDoubles'), t('diceLab.checkDoublesHint'))}
          {check.doubles && flag('doubleZero', t('diceLab.checkDoubleZero'), t('diceLab.checkDoubleZeroHint'))}
          {check.doubles && flag('fumbleOnlyOver', t('diceLab.checkFumbleOnlyOver'), t('diceLab.checkFumbleOnlyOverHint'))}
          {flag('exact', t('diceLab.checkExact'), t('diceLab.checkExactHint'))}
          <CheckNumber
            label={t('diceLab.checkFumbleFrom')}
            value={check.fumble?.from}
            least={2}
            disabled={disabled}
            onChange={(from) => change({ fumble: fumbleWith(check.fumble, { from }) }, 'typing')}
          />
          <CheckNumber
            label={t('diceLab.checkFumbleBelow')}
            value={check.fumble?.below}
            least={1}
            disabled={disabled}
            onChange={(below) => change({ fumble: fumbleWith(check.fumble, { below }) }, 'typing')}
          />
          <p className="atlas-csm-hint">{t('diceLab.checkFumbleHint')}</p>
        </>
      )}
    </div>
  );
}

function degreeChoices(degree: CheckDegree | undefined): { labels: Record<string, string>; hints: Record<string, string> } {
  const labels: Partial<Record<DegreeChoice, string>> = { none: t('diceLab.checkDegreeNone') };
  const hints: Partial<Record<DegreeChoice, string>> = { none: t('diceLab.checkDegreeNoneHint') };
  // Bands are only shown where the set has them: the lab does not edit them.
  if (degree?.kind === 'bands') {
    labels.bands = t('diceLab.checkDegreeBands', { names: formatList(degree.bands.map((band) => band.name)) });
    hints.bands = t('diceLab.checkDegreeBandsHint');
  }
  labels['tens-difference'] = t('diceLab.checkDegreeTensDifference');
  hints['tens-difference'] = t('diceLab.checkDegreeTensDifferenceHint');
  labels['roll-tens'] = t('diceLab.checkDegreeRollTens');
  hints['roll-tens'] = t('diceLab.checkDegreeRollTensHint');
  return { labels, hints };
}

/** The degree a kind starts with when it is picked; the one the set has where it is the same kind. */
function startOf(kind: CheckDegree['kind'], current: CheckDegree | undefined): CheckDegree {
  if (current?.kind === kind) return current;
  return kind === 'bands' ? { kind, bands: [] } : { kind };
}

type RollTens = Extract<CheckDegree, { kind: 'roll-tens' }>;

/** The roll's-tens degree with some of its options changed; undefined takes one away. */
function withLevels(degree: RollTens, fields: { [K in Exclude<keyof RollTens, 'kind'>]?: RollTens[K] | undefined }): CheckDegree {
  const next = { ...degree, ...fields };
  return {
    kind: 'roll-tens',
    ...(next.least !== undefined && { least: next.least }),
    ...(next.critLevels !== undefined && { critLevels: next.critLevels }),
    ...(next.overflow && { overflow: true as const }),
  };
}

/** The fumble range with one bound changed; none once both are empty. */
function fumbleWith(fumble: RollUnderCheck['fumble'], bound: { from?: number | undefined; below?: number | undefined }): RollUnderCheck['fumble'] {
  const from = 'from' in bound ? bound.from : fumble?.from;
  const below = 'below' in bound ? bound.below : fumble?.below;
  if (from === undefined && below === undefined) return undefined;
  // A bound left empty waits as NaN, so the range is not written half set.
  return { from: from ?? NaN, below: below ?? NaN };
}

interface CheckNumberProps {
  label: string;
  /** Undefined for empty; NaN while half typed. */
  value: number | undefined;
  least: number;
  most?: number;
  disabled: boolean;
  onChange: (value: number | undefined) => void;
}

function CheckNumber({ label, value, least, most = MAX_SET_SIDES, disabled, onChange }: CheckNumberProps): React.ReactElement {
  const id = useId();
  const valid = value === undefined || (Number.isInteger(value) && value >= least && value <= most);
  return (
    <>
      <div className="atlas-dice-lab__option">
        <label className="atlas-dice-lab__option-label" htmlFor={id}>{label}</label>
        <input
          id={id}
          type="number"
          className="atlas-csm-input atlas-dice-lab__number"
          min={least}
          max={most}
          step={1}
          disabled={disabled}
          aria-invalid={!valid || undefined}
          value={value === undefined || Number.isNaN(value) ? '' : value}
          onChange={(event) => {
            const typed = event.target.value.trim();
            onChange(typed === '' ? undefined : Number(typed));
          }}
        />
      </div>
      {!valid && <p className="atlas-csm-hint atlas-csm-hint--error" role="alert">{t('diceLab.checkNumberInvalid', { least, most })}</p>}
    </>
  );
}
