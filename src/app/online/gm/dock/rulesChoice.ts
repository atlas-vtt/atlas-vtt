import { setIcon } from 'obsidian';
import { t } from '../../../i18n';
import { createAtlasButton } from '../../../ui/atlasButton';
import type { RulesOwner } from '../tableRules.ts';

export interface RulesChoiceActions {
  /** Lets the maps at the table play by the campaign's game system, or by their collections'. */
  useRules(owner: RulesOwner): void;
}

const OWNERS: readonly RulesOwner[] = ['campaign', 'collection'];

/**
 * Whose rules the table's maps play by, as one row like those around it, shown only where the
 * campaign's differ from this map's collection. The arrow keys choose, as in a radio group.
 */
export function renderRulesChoice(layer: HTMLElement, chosenOwner: RulesOwner | null, actions: RulesChoiceActions, disabled = false): void {
  if (chosenOwner === null) return;
  const row = layer.createDiv({ cls: 'atlas-online-rules' });
  setIcon(row.createSpan({ cls: 'atlas-online-invite__icon', attr: { 'aria-hidden': 'true' } }), 'book-open');
  const label = row.createSpan({ cls: 'atlas-online-rules__label', text: t('online.rules.label'), attr: { id: `${layer.id || 'atlas-online'}-rules` } });
  const track = row.createDiv({ cls: 'atlas-segmented atlas-segmented--fit', attr: { role: 'radiogroup', 'aria-labelledby': label.id } });
  for (const owner of OWNERS) {
    const chosen = chosenOwner === owner;
    const other = owner === 'campaign' ? 'collection' : 'campaign';
    const option = createAtlasButton(track, {
      text: t(owner === 'campaign' ? 'online.rules.campaign' : 'online.rules.collection'),
      variant: 'ghost',
      cls: ['atlas-segmented__option', ...(chosen ? ['atlas-active'] : [])],
      attr: { role: 'radio', 'aria-checked': String(chosen), tabindex: chosen ? '0' : '-1', 'data-focus-key': `rules-${owner}` },
      onClick: () => {
        if (!chosen) actions.useRules(owner);
      },
    });
    option.disabled = disabled;
    option.addEventListener('keydown', (event) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(event.key)) return;
      event.preventDefault();
      // The surface is drawn anew and gives focus back by this key: to the option chosen now.
      option.dataset.focusKey = `rules-${other}`;
      actions.useRules(other);
    });
  }
}
