import type { App } from 'obsidian';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { Rect } from './panelGeometry';
import type { PanelMode, PanelRecord } from './panelPlace';
import { around } from './panelShape';

/**
 * Obsidian's device-local storage key: how the importer's panels opened last on this device, never synced. Named by the
 * plugin's former id (`formerPlugin.ts`) and kept, so the panels open where they did before the move to Atlas Books.
 */
export const PANEL_PREFS_KEY = 'atlas-statblock-importer-panels';

/** The mode a panel opens in and the box it floats in, as last left. */
export interface PanelPrefs {
  readonly mode: PanelMode;
  /** The box of a panel that keeps no shape; null until a panel floated. */
  readonly rect: Rect | null;
  /** The height a panel that keeps a shape was last left at; null until one was moved or resized. */
  readonly shapedHeight: number | null;
}

type DeviceStorage = Pick<App, 'loadLocalStorage' | 'saveLocalStorage'>;

const FIRST_OPEN: PanelPrefs = { mode: 'floating', rect: null, shapedHeight: null };

const isSize = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function rectOf(value: unknown): Rect | null {
  if (!isPlainRecord(value)) return null;
  const { x, y, width, height } = value;
  return isSize(x) && isSize(y) && isSize(width) && isSize(height) && width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** What this device keeps of the last panel: the first open's when it keeps nothing, or something unreadable. */
export function readPanelPrefs(storage: DeviceStorage): PanelPrefs {
  const stored: unknown = storage.loadLocalStorage(PANEL_PREFS_KEY);
  if (!isPlainRecord(stored)) return FIRST_OPEN;
  const { shapedHeight } = stored;
  return { mode: stored.mode === 'full' ? 'full' : 'floating', rect: rectOf(stored.rect), shapedHeight: isSize(shapedHeight) && shapedHeight > 0 ? shapedHeight : null };
}

/**
 * What a panel moved or resized to `rect` leaves the next one: its box, or, keeping a shape, its height and a box of
 * the size it had without one around where it now stands, so the next panel opens where this one was left, in its kind.
 */
export function keptBoxes(panel: Pick<PanelRecord, 'shaping'> | undefined, rect: Rect): Partial<PanelPrefs> {
  const shaping = panel?.shaping;
  if (!shaping?.shape) return { rect };
  return { rect: around(rect, shaping.memory.other ?? rect), shapedHeight: rect.height };
}

/** Keeps `change` over what this device kept. */
export function writePanelPrefs(storage: DeviceStorage, change: Partial<PanelPrefs>): void {
  storage.saveLocalStorage(PANEL_PREFS_KEY, { ...readPanelPrefs(storage), ...change });
}
