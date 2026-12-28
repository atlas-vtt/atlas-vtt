import type { ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import type { SelectionAction } from '../selection/selectionActions';
import type { TokenActionHost } from '../selection/tokenActionList';
import type { TokenEntity } from '../types';
import { t } from '../i18n';
import { pickColour } from './pickColour';
import { lookSource } from '../tokenLooks/lookSource';
import { levelObjects } from '../levels/levelObjects';
import { mapTokens } from '../tokens/offMap';
import { placedChange, placedLibraryToken } from './placedLook';

/** The ring colours a placed token's menu offers; any other comes from Custom. */
export const RING_COLORS = (): { name: string; value: string | null }[] => [
  { name: t('color.default'), value: null },
  { name: t('color.blue'), value: '#086ddd' },
  { name: t('color.orange'), value: '#ec7500' },
  { name: t('color.red'), value: '#e93147' },
  { name: t('color.yellow'), value: '#e0ac00' },
  { name: t('color.brown'), value: '#a97142' },
  { name: t('color.purple'), value: '#7852ee' },
  { name: t('color.green'), value: '#08b94e' },
  { name: t('color.pink'), value: '#d53984' },
  { name: t('color.cyan'), value: '#00bfbc' },
  { name: t('color.gray'), value: '#ababab' },
  { name: t('color.white'), value: '#ffffff' },
];

/**
 * Ring Color in a placed token's menu and the selection's bar, with Custom for any colour. A choice changes the
 * selection the token belongs to in one undo step; the colour the token shows is ticked. The rest of its ring is
 * chosen in Edit token, which keeps the menu short.
 */
export function ringColourAction({ app, store }: TokenActionHost, token: TokenEntity, targets: readonly string[]): SelectionAction {
  const colour = (value: string | null): void => {
    const tokens = mapTokens(levelObjects(store.getState()));
    store.getState().updateTokens(targets.flatMap((id) => {
      const target = tokens[id];
      return target ? [{ id, changes: placedChange(target, { colour: value }, placedLibraryToken(app, target)?.look) }] : [];
    }));
  };
  const shown = lookSource.shownLook(token).colour;
  const presets = RING_COLORS();
  const custom = shown !== null && !presets.some((preset) => preset.value === shown);
  const choices: ContextMenuEntry[] = [
    ...presets.map((preset): ContextMenuEntry => ({
      type: 'item',
      label: preset.name,
      checked: preset.value === shown,
      onClick: () => colour(preset.value),
    })),
    { type: 'item', label: t('token.customColour'), checked: custom, onClick: () => pickColour(activeDocument, shown ?? undefined, colour) },
  ];
  return { kind: 'choices', id: 'ring', enabled: true, label: t('token.ringColor'), icon: 'circle', choices };
}
