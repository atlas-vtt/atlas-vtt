// @vitest-environment jsdom
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { useSettingsPageTurns, type PageTurns } from '../../src/ui/read/PageTurnContext';
import type { TurnSounds } from '../../src/ui/read/pageTurnSound';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

describe('a book\'s page turns, as the settings say', () => {
  it('follow the two switches, and keep the window\'s audio while the book shows with its sound on', async () => {
    const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: () => Promise.resolve() });
    await settings.load();
    const held: Window[] = [];
    let released = 0;
    const sounds: TurnSounds = { hold: (win) => (held.push(win), () => void released++), play: () => undefined };
    let shown: PageTurns | null = null;
    function Book(): React.JSX.Element {
      const book = useRef<HTMLDivElement>(null);
      shown = useSettingsPageTurns(settings, sounds, book);
      return React.createElement('div', { ref: book });
    }
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(React.createElement(Book)));
    expect([shown, held, released]).toEqual([{ animate: true, sounds }, [window], 0]);
    act(() => settings.setPageTurnAnimation(false));
    act(() => settings.setPageTurnSound(false));
    expect([shown, held.length, released]).toEqual([{ animate: false, sounds: null }, 1, 1]);
    act(() => settings.setPageTurnSound(true));
    act(() => root.unmount());
    expect([held.length, released]).toEqual([2, 2]);
    host.remove();
  });
});
