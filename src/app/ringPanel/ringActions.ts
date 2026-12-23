import type { ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import type { SelectionAction } from '../selection/selectionActions';
import type { TokenActionHost } from '../selection/tokenActionList';
import type { TokenEntity } from '../types';
import { t } from '../i18n';
import { pickColour } from './pickColour';
import { lookSource } from '../tokenLooks/lookSource';
import { changePlacedLooks } from './vellum/placedVellum';

/** The ring colours a placed token's menu offers; any other comes from Custom…. */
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
 * A placed token's ring in its menu and the selection's bar: Ring… opens the ring panel (the GM's), and
 * Ring Color stays one click, with Custom… for any colour. Each choice changes the selection the token
 * belongs to in one undo step, the way the panel does; the colour the token shows is ticked.
 */
export function ringActions(host: TokenActionHost, token: TokenEntity, targets: readonly string[], at: { x: number; y: number }): SelectionAction[] {
  const colour = (value: string | undefined): void => changePlacedLooks(host.app, host.store, targets, { colour: value ?? null });
  const shown = lookSource.shownLook(token).colour;
  const presets = RING_COLORS();
  const custom = shown !== null && !presets.some((preset) => preset.value === shown);
  const choices: ContextMenuEntry[] = [
    ...presets.map((preset): ContextMenuEntry => ({
      type: 'item',
      label: preset.name,
      checked: preset.value === shown,
      onClick: () => colour(preset.value ?? undefined),
    })),
    { type: 'item', label: t('token.customColour'), checked: custom, onClick: () => pickColour(activeDocument, shown ?? undefined, colour) },
  ];
  return [
    ...(host.isPlayerView ? [] : [{ kind: 'run' as const, id: 'ring-panel', enabled: true, label: t('ringPanel.open'), icon: 'circle-dot', run: () => host.ringPanel(targets, at) }]),
    { kind: 'choices', id: 'ring', enabled: true, label: t('token.ringColor'), icon: 'circle', choices },
  ];
}
