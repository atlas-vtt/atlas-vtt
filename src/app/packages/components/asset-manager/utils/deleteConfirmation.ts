import type { ConfirmDialogOptions } from '../../../../ui/confirmDialog';
import type { Asset } from '../../../../services/AssetService';
import type { AssetDeletePlan } from '../../../../services/assetDelete';
import type { BooksGoing } from '../../../../books/libraryBooks';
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
  const tokens = plan.trashedArt.length;
  const scenes = plan.asked.filter((asset) => asset.type === 'scene').length;
  return [
    ...(tokens > 0 ? [t('am.delete.tokenArt', { count: tokens })] : []),
    ...(scenes > 0 ? [t('am.delete.sceneMaps', { count: scenes })] : []),
  ];
}

/** Where the tokens are used: the encounters they leave, those left empty, the maps that place them and the notes that show their art. */
function uses(plan: Pick<AssetDeletePlan, 'encounters' | 'emptied' | 'scenes' | 'notes'>): string[] {
  const { encounters, emptied, scenes, notes } = plan;
  return [
    ...(encounters.length > 0 ? [t('am.impact.encounters', { count: encounters.length, names: listNames(encounters.map((group) => group.name)) })] : []),
    ...(emptied.length > 0 ? [t('am.impact.emptied', { names: listNames(emptied.map((group) => group.name)) })] : []),
    ...(scenes.length > 0 ? [t('am.impact.maps', { count: scenes.length, names: listNames(scenes.map((file) => file.basename)) })] : []),
    ...(notes.length > 0 ? [t('am.impact.notes', { count: notes.length, names: listNames(notes.map((file) => file.basename)) })] : []),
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

/** What the books in deleted collections come to: forgotten, and their PDFs in the vault staying or trashed with a folder. */
function forgottenBooks({ count, pdfsKept, pdfsTrashed }: BooksGoing): string[] {
  if (count === 0) return [];
  if (pdfsTrashed === 0) return [t(pdfsKept === 0 ? 'am.manage.forgetsBooks' : 'am.manage.forgetsBooksPdfsStay', { count })];
  return [t(pdfsKept === 0 ? 'am.manage.forgetsBooksPdfsTrashed' : 'am.manage.forgetsBooksSomePdfsTrashed', { count })];
}

/**
 * The confirmation of deleting collections from the Manage dialog. It says what happens outside
 * them: the encounters that stay and lose tokens, those left empty, and the maps that stay and lose
 * placements. What lies inside them goes whole, as its first line says, and `books` of a book
 * provider are forgotten with them.
 */
export function collectionDeleteConfirmation(collections: readonly { id: string; name: string }[], plan: AssetDeletePlan, books: BooksGoing): ConfirmDialogOptions {
  const [first] = collections;
  const deleted = new Set(collections.map((collection) => collection.id));
  const emptied = new Set(plan.emptied.map((group) => group.id));
  return {
    title: collections.length === 1 && first ? t('am.manage.deleteCollection', { name: first.name }) : t('am.manage.deleteCollections', { count: collections.length }),
    message: [t('am.manage.toTrash', { count: collections.length }), ...forgottenBooks(books), ...uses({
      encounters: plan.encounters.filter((group) => !deleted.has(group.collection) && !emptied.has(group.id)),
      emptied: plan.emptied.filter((group) => !deleted.has(group.collection)),
      scenes: plan.scenes,
      notes: plan.notes,
    })],
    confirmLabel: t('common.delete'),
    destructive: true,
  };
}
