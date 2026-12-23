import { t } from '../../../i18n';
import { createAtlasButton } from '../../../ui/atlasButton';
import type { RulesOwner, TableRules } from '../tableRules.ts';

export interface RulesChoiceActions {
  /** Lets the maps at the table play by the campaign's game system, or by their collections'. */
  useRules(owner: RulesOwner): void;
}

const OWNERS: readonly RulesOwner[] = ['campaign', 'collection'];

/** What the choice means for the map the GM is on, a sentence each. */
function meaning({ owner, campaign, collection }: TableRules): string[] {
  if (owner === 'collection') return [collection === null ? t('campaign.systemNoneSummary') : t('online.rules.collectionNote', { collection })];
  return [t('online.rules.campaignNote', { campaign }), ...(collection === null ? [] : [t('online.rules.hiddenNote', { collection })])];
}

/**
 * Whose rules the table's maps play by, shown only where the campaign's differ from this map's
 * collection: a GM reads before the table starts why conditions and resources will change, and
 * keeps the collection's with one press. The arrow keys choose, as in a radio group.
 */
export function renderRulesChoice(layer: HTMLElement, rules: TableRules | null, actions: RulesChoiceActions, disabled = false): void {
  if (rules === null) return;
  const section = layer.createDiv({ cls: 'atlas-online-rules' });
  const label = section.createDiv({ cls: 'atlas-online-campaigns__label', text: t('online.rules.label'), attr: { id: `${layer.id || 'atlas-online'}-rules` } });
  const track = section.createDiv({ cls: 'atlas-segmented atlas-segmented--fit', attr: { role: 'radiogroup', 'aria-labelledby': label.id } });
  for (const owner of OWNERS) {
    const chosen = rules.owner === owner;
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
  section.createDiv({ cls: 'atlas-online-help atlas-online-rules__note', text: meaning(rules).join(' ') });
}
