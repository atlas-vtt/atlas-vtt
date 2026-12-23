import type { Plugin } from 'obsidian';
import { WidgetSyncService } from '../services/WidgetSyncService';
import { waitBeforeQuit } from '../utils/quitTasks';

/**
 * A timer running when Obsidian quits is saved at the time it has left: Obsidian awaits the
 * workspace's `quit` tasks, given one only while a timer runs. Unloading Atlas otherwise only
 * starts that save (Obsidian does not await an unload), and a crash leaves the last one-minute save.
 */
export function registerWidgetTimerQuit(plugin: Plugin): void {
  const { app } = plugin;
  plugin.registerEvent(app.workspace.on('quit', (tasks) => {
    const save = WidgetSyncService.forApp(app)?.saveForQuit();
    if (save) waitBeforeQuit(tasks, save, 'Saving running timers');
  }));
}
