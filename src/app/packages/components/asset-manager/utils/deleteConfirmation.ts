import type { ConfirmDialogOptions } from '../../../../ui/confirmDialog';
import type { Asset } from '../../../../services/AssetService';
import type { AssetDeletePlan } from '../../../../services/assetDelete';
import { t } from '../../../../i18n';

/** How many names a deletion lists before it counts the rest. */
const NAMED_ITEMS = 3;

/** How many names a paragraph on where the tokens are used lists before it counts the rest. */
const NAMED_USES = 5;

/** The first names of `assets`, then how many more there are. */
function namedItems(assets: readonly Asset[]): string[] {
  const named = assets.slice(0, NAMED_ITEMS).map((asset) => asset.name);
  const rest = assets.length - named.length;
  return rest > 0 ? [...named, t('am.delete.more', { count: rest })] : named;
}

function listNames(names: readonly string[]): string {
  const shown = names.slice(0, NAMED_USES).map((name) => t('common.quoted', { name })).join(', ');
  return names.length > NAMED_USES ? t('am.impact.more', { names: shown, count: names.length - NAMED_USES }) : shown;
}

/** What goes to the trash along with the assets themselves, by their kinds: a token's art only where no token that stays shows it. */
function companions(plan: AssetDeletePlan): string[] {
  const tokens = plan.tokenArt.goes.length;
  const scenes = plan.asked.filter((asset) => asset.type === 'scene').length;
  return [
    ...(tokens > 0 ? [t('am.delete.tokenArt', { count: tokens })] : []),
    ...(scenes > 0 ? [t('am.delete.sceneMaps', { count: scenes })] : []),
  ];
}

/** Where the tokens are used: the encounters they leave, those left empty, and the maps that place them. */
function uses(plan: AssetDeletePlan): string[] {
  const { encounters, emptied, scenes } = plan;
  return [
    ...(encounters.length > 0 ? [t('am.impact.encounters', { count: encounters.length, names: listNames(encounters.map((group) => group.name)) })] : []),
    ...(emptied.length > 0 ? [t('am.impact.emptied', { names: listNames(emptied.map((group) => group.name)) })] : []),
    ...(scenes.length > 0 ? [t('am.impact.maps', { count: scenes.length, names: listNames(scenes.map((file) => file.basename)) })] : []),
  ];
}

/**
 * The confirmation of deleting from the asset manager: it names what was asked for (the first
 * three and how many more) and says what goes with it, as `plan` holds it.
 */
export function deleteConfirmation(plan: AssetDeletePlan): ConfirmDialogOptions {
  const { asked } = plan;
  const [first] = asked;
  const single = asked.length === 1 && first !== undefined;
  return {
    title: single ? t('am.delete.titleOne', { name: first.name }) : t('am.delete.titleMany', { count: asked.length }),
    message: [t('am.delete.toTrash', { count: asked.length }), ...companions(plan), ...uses(plan)],
    list: single ? undefined : namedItems(asked),
    icon: 'trash-2',
    confirmLabel: single ? t('common.delete') : t('am.manage.deleteItems', { count: asked.length }),
    destructive: true,
  };
}
