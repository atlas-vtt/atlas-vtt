import '../setup/obsidianDom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { followCorner } from '../../src/app/api/overlayCorner';
import { DASHBOARD_THEME } from './dashboardTheme';

/**
 * The corner room an overlay host carries, measured from a map view laid out by the plugin's real stylesheet: the
 * bottom row with online play's place as `BottomToolbarRow` and `OnlinePlaySlot` render it.
 */

const VIEW = `
  <div class="atlas-bottom-toolbar-row">
    <div class="atlas-bottom-toolbar-row__lead">
      <div class="atlas-side-bar" data-side-bar="online"><div class="atlas-side-bar__content atlas-online-place"></div></div>
    </div>
    <div class="atlas-bottom-toolbar-row__start"><div class="atlas-online-room"></div></div>
    <div class="atlas-vtt-toolbar" style="width: 300px; height: 48px"></div>
  </div>`;

describe('an overlay host\'s corner room', () => {
  const style = document.createElement('style');
  style.textContent = DASHBOARD_THEME + css;
  // Obsidian's workspace leaf: it holds the view's fixed elements.
  const leaf = document.createElement('div');
  let stop = (): void => undefined;

  beforeEach(async () => {
    await page.viewport(1000, 700);
    document.head.append(style);
    document.body.className = 'theme-dark';
    leaf.style.cssText = 'position: relative; width: 900px; height: 600px; contain: strict';
    leaf.innerHTML = `<div class="atlas-vtt-plugin" style="position: absolute; inset: 0">${VIEW}</div>`;
    document.body.append(leaf);
  });

  afterEach(() => {
    stop();
    leaf.remove();
    style.remove();
    document.body.className = '';
  });

  it('is online play\'s button with its inset from the view\'s bottom edge, and none while the toolbar editor hides it', async () => {
    const view = leaf.querySelector<HTMLElement>('.atlas-vtt-plugin')!;
    const host = leaf.createDiv();
    stop = followCorner(view, host);
    expect(host.style.getPropertyValue('--atlas-overlay-corner-room')).toBe('59px');

    leaf.querySelector('.atlas-side-bar')!.setAttribute('hidden', '');
    await expect.poll(() => host.style.getPropertyValue('--atlas-overlay-corner-room')).toBe('0px');
  });
});
