import '../setup/obsidianDom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import css from '../../styles/main.scss?inline';
import { showNotice } from '../../src/app/ui/notice';

const STYLE = `.notice-container { position: fixed; top: 22px; right: 0; padding: 10px; } .notice { display: flex; }\n${css}`;

/** Another window of Obsidian's, as a popout is: with the plugin's styles, and Obsidian's DOM helpers as Obsidian adds them to every window. */
function popout(): { win: Window; doc: Document } {
  const frame = document.body.createEl('iframe');
  frame.style.cssText = 'width: 900px; height: 600px; border: 0';
  const win = frame.contentWindow!;
  const doc = frame.contentDocument!;
  const own = (win as unknown as { Element: typeof Element }).Element.prototype;
  for (const name of Object.getOwnPropertyNames(Element.prototype)) {
    if (!(name in own)) Object.defineProperty(own, name, Object.getOwnPropertyDescriptor(Element.prototype, name)!);
  }
  doc.head.createEl('style', { text: STYLE });
  return { win, doc };
}

/** Obsidian's focus handler of a window: from then on it is the active one. */
function focusOn(win: Window): void {
  activeWindow = win;
  activeDocument = win.document;
}

const noticesIn = (doc: Document): HTMLElement[] => [...doc.querySelectorAll<HTMLElement>('.notice.atlas-notice')];

describe('where an Atlas notice shows', () => {
  afterEach(() => {
    focusOn(window);
    document.body.replaceChildren();
    document.head.querySelector('style[data-notice-window]')?.remove();
  });

  it('shows in the main window, and visibly, while Obsidian counts the player window active', async () => {
    document.head.createEl('style', { text: STYLE, attr: { 'data-notice-window': '' } });
    const player = popout();
    player.doc.body.addClass('atlas-player-window');
    focusOn(player.win);

    showNotice('Player view shows The Stable');

    expect(noticesIn(player.doc)).toHaveLength(0);
    const [notice] = noticesIn(document);
    expect(notice?.textContent).toBe('Player view shows The Stable');
    // The player window stays the one Obsidian counts active: the notice only went elsewhere.
    expect(activeWindow).toBe(player.win);
    await vi.waitFor(() => expect(getComputedStyle(notice!).opacity).toBe('1'));
  });

  it('shows with its entrance in a popout of the GM\'s that is active', async () => {
    const gm = popout();
    focusOn(gm.win);

    showNotice('Copied');

    const [notice] = noticesIn(gm.doc);
    expect(notice).toBeDefined();
    expect(noticesIn(document)).toHaveLength(0);
    // At rest where its entrance ends, and seen there.
    await vi.waitFor(() => expect(gm.win.getComputedStyle(notice!).transform).toBe('matrix(1, 0, 0, 1, 0, 0)'));
    expect(gm.win.getComputedStyle(notice!).opacity).toBe('1');
  });
});
