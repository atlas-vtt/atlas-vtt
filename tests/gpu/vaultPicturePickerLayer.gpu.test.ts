import '../setup/obsidianDom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import panelCss from '../../src/app/ringPanel/ring-panel.scss?inline';
import pickerCss from '../../src/app/ui/vault-picture-picker.scss?inline';

/** Obsidian's own rule for its modals, which its stylesheet has and the test page lacks. */
const OBSIDIAN = '.modal-container { position: fixed; inset: 0; z-index: 50; } .prompt { width: 100%; height: 100%; }';

/** The element drawn on top at the middle of the window. */
const onTop = (): Element | null => document.elementFromPoint(innerWidth / 2, innerHeight / 2);

describe('the layer of the picker of a picture of the vault', () => {
  const style = document.createElement('style');
  style.textContent = OBSIDIAN + css + panelCss + pickerCss;
  const host = document.createElement('div');

  beforeEach(async () => {
    await page.viewport(1000, 700);
    document.head.append(style);
    document.body.append(host);
  });

  afterEach(() => {
    host.remove();
    style.remove();
  });

  it.each([
    ['the token creator', '<div class="atlas-vtt-plugin"><div class="atlas-vtt-root atlas-token-creator"></div></div>', 'atlas-token-creator'],
    ['the ring panel', '<div class="atlas-vtt-plugin"><div class="atlas-ring-popover" style="inset: 0; width: 100vw; height: 100vh; max-height: none"></div></div>', 'atlas-ring-popover'],
  ])('is in front of %s', (_name, dialog, covered) => {
    host.innerHTML = dialog;
    expect(onTop()?.classList).toContain(covered);
    host.insertAdjacentHTML('beforeend', '<div class="modal-container atlas-vault-picture-picker"><div class="prompt"></div></div>');
    expect(onTop()?.classList).toContain('prompt');
  });
});
