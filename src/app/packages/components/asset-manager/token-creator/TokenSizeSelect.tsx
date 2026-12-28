import React from 'react';
import { ObsidianMenuDropdown } from '../../shared/ObsidianMenuDropdown';
import { TOKEN_SIZE_OPTIONS } from '../../../../pixi/token-renderer/tokenSizeOptions';
import { t } from '../../../../i18n';

// Prefix numeric keys so JavaScript preserves the size order rather than sorting integer keys first.
const OPTION_PREFIX = 'size:';
const OPTIONS: Record<string, string> = Object.fromEntries(TOKEN_SIZE_OPTIONS.map(option => [`${OPTION_PREFIX}${option.size}`, option.label]));

/** Picks the default grid footprint of a token; `value` is the size multiplier, undefined means 1×1, null several tokens that differ. */
export function TokenSizeSelect({ value, onChange, className, disabled, labelledBy }: {
  value: number | undefined | null;
  onChange: (size: number) => void;
  className?: string;
  disabled?: boolean;
  /** Id of a visible label. */
  labelledBy?: string;
}): React.JSX.Element {
  return <ObsidianMenuDropdown {...(className && { className })} {...(disabled && { disabled })} {...(labelledBy && { labelledBy })} value={value === null ? '' : `${OPTION_PREFIX}${value ?? 1}`} placeholder={t('ringPanel.mixed')} options={OPTIONS} onChange={next => onChange(Number(next.slice(OPTION_PREFIX.length)))} />;
}
