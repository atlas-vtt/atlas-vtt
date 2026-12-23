import { describe, expect, it } from 'vitest';
import { App } from 'obsidian';
import { PANEL_PREFS_KEY, readPanelPrefs, writePanelPrefs } from '../../src/panels/panelPrefs';

describe('how panels open on this device', () => {
  it('floats the first time, then keeps the last mode and box', () => {
    const app = new App();
    expect(readPanelPrefs(app)).toEqual({ mode: 'floating', rect: null, shapedHeight: null });
    writePanelPrefs(app, { mode: 'full' });
    writePanelPrefs(app, { rect: { x: 1, y: 2, width: 600, height: 400 } });
    writePanelPrefs(app, { shapedHeight: 700 });
    expect(readPanelPrefs(app)).toEqual({ mode: 'full', rect: { x: 1, y: 2, width: 600, height: 400 }, shapedHeight: 700 });
  });

  it('reads what it cannot use as the first open', () => {
    const app = new App();
    app.saveLocalStorage(PANEL_PREFS_KEY, { mode: 'sideways', rect: { x: 'a', width: -1 }, shapedHeight: -5 });
    expect(readPanelPrefs(app)).toEqual({ mode: 'floating', rect: null, shapedHeight: null });
  });
});
