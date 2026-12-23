import { Scope, type App } from 'obsidian';
import { SettingsService } from '../services/SettingsService';
import { canRunMapHotkeys, hotkeyFromEvent, mapHotkeyOfEvent } from './mapHotkeys';

/** Obsidian's hotkeys carry Ctrl/Cmd or Alt; a plain key (Escape, a tool's letter) is left to its scopes. */
const COMMAND_MODIFIER = /^(Mod|Alt)\+/;

/**
 * The map view's key scope (`View.scope`). Obsidian asks the active view's scope before its own
 * hotkeys, and a hotkey that takes a key prevents its default (`Mod+D` deletes a paragraph), which
 * the map's shortcuts then skip as another control's (`canRunMapHotkeys`). A map shortcut with
 * Ctrl/Cmd or Alt is claimed here: `true` ends Obsidian's search without preventing the default, so
 * the key reaches the map's own listener (`useMapHotkeys`) and no hotkey of Obsidian runs on it.
 * Any other key goes on to Obsidian (`undefined`), as do keys typed into a text field.
 */
export function createMapHotkeyScope(app: App, viewId: string): Scope {
  const scope = new Scope(app.scope);
  scope.register(null, null, (event: KeyboardEvent): true | undefined => {
    const key = hotkeyFromEvent(event);
    if (!key || !COMMAND_MODIFIER.test(key) || !canRunMapHotkeys(event, viewId)) return undefined;
    return mapHotkeyOfEvent(event, SettingsService.forApp(app)) ? true : undefined;
  });
  return scope;
}
