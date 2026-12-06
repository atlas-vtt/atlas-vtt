import { levelObjects, type LevelObjectsState } from '../levels/levelObjects';

/** What the selection of lights is read from: the store's `selectedIds`, the one record of selected lights with every tool. */
export type LightSelectionState = LevelObjectsState & { readonly selectedIds: readonly string[] };

/** The selected lights of the level the view shows, in the order they were selected. */
export function selectedLights(state: LightSelectionState): string[] {
  const { lights } = levelObjects(state);
  return state.selectedIds.filter((id) => lights[id] !== undefined);
}

/**
 * The selection after a press on light `lightId`, or null where it stays as it is. Adding
 * (`add`: Shift, Select more, Ctrl or Cmd) toggles the light and keeps everything else selected,
 * tokens too; a plain press selects it alone.
 */
export function selectionAfterLightPress(state: LightSelectionState, lightId: string, add: boolean): string[] | null {
  const selected = state.selectedIds;
  if (add) return selected.includes(lightId) ? selected.filter((id) => id !== lightId) : [...selected, lightId];
  return [lightId];
}

