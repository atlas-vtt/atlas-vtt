import '../setup/obsidianDom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import type { Notice } from 'obsidian';
import css from '../../styles/main.scss?inline';
import { animateNotice } from '../../src/app/ui/noticeMotion';

/** Obsidian's own rules for its notices (`app.css` of 1.15.1), which the plugin's stylesheet builds on. */
const OBSIDIAN = `
  body { --layer-notice: 60; }
  .notice-container { z-index: var(--layer-notice); position: fixed; top: 22px; inset-inline-end: 0; padding: 10px; overflow: hidden; pointer-events: none; }
  .notice { display: flex; pointer-events: auto; }
`;

/** The token creator as the asset manager shows it: in the portal host under <body> (`MainToolbar`), over the whole window. */
const CREATOR = '<div class="atlas-vtt-plugin"><div class="atlas-token-creator"><div class="atlas-token-creator__window"></div></div></div>';

/** A notice as Obsidian makes it, in its container under <body>, given Atlas' look and motion as `showNotice` does. */
function showNotice(text: string): HTMLElement {
  const container = document.body.createDiv({ cls: 'notice-container' });
  const el = container.createDiv({ cls: 'notice atlas-notice', text });
  animateNotice({ containerEl: el, hide: (): void => undefined } as unknown as Notice);
  return el;
}

/** The element drawn on top at the middle of `el`. */
function onTopOf(el: HTMLElement): Element | null {
  const box = el.getBoundingClientRect();
  return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
}

/**
 * A save of the creator that fails says so in a notice while the creator stays open. The creator's
 * backdrop blurs everything under it, so a notice drawn below it cannot be read.
 */
describe('a notice shown while the token creator is open', () => {
  const style = document.createElement('style');
  style.textContent = OBSIDIAN + css;
  const host = document.createElement('div');

  beforeEach(async () => {
    await page.viewport(1000, 700);
    document.head.append(style);
    document.body.append(host);
    host.innerHTML = CREATOR;
  });

  afterEach(() => {
    document.body.replaceChildren();
    style.remove();
  });

  it('stands in front of the creator and its backdrop', () => {
    const notice = showNotice('Could not save 1 map: EACCES');
    expect(onTopOf(notice)).toBe(notice);
  });
});
