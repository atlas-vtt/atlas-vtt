import '../setup/obsidianDom';
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import css from '../../styles/main.scss?inline';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { RingPanel } from '../../src/app/ringPanel/RingPanel';
import { RingPopover } from '../../src/app/ringPanel/RingPopover';

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

/** A ring's right-click menu opens where the pointer is, over the panel: inside the panel's box it once hung far off the screen. */
it('opens a ring\'s menu at the pointer, above the panel', async () => {
  document.head.appendChild(document.createElement('style')).textContent = css;
  const { app } = createInMemoryApp();
  const anchor = document.body.appendChild(document.createElement('button'));
  anchor.style.cssText = 'position: fixed; left: 300px; top: 200px; width: 120px; height: 32px';
  render(React.createElement(RingPopover, { anchor, label: 'Ring', onClose: () => undefined },
    React.createElement(RingPanel, { app, values: [{ ring: undefined, colour: null, background: undefined, over: false }], look: { shown: { ring: null, colour: null, background: null, art: { picture: null, scale: 1, x: 0, y: 0 }, over: null, effects: [] }, pictureUrl: () => null }, art: null, onChange: () => undefined })));
  await new Promise((resolve) => setTimeout(resolve, 200));
  const tile = document.querySelector<HTMLElement>('.atlas-ring-tile__choose[aria-label="Oak"]')!;
  const box = tile.getBoundingClientRect();
  const at = { clientX: Math.round(box.left + box.width / 2), clientY: Math.round(box.top + box.height / 2) };
  act(() => { fireEvent.contextMenu(tile, at); });
  await new Promise((resolve) => setTimeout(resolve, 250));
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!.getBoundingClientRect();
  expect(Math.abs(menu.left - at.clientX)).toBeLessThan(12);
  expect(Math.abs(menu.top - at.clientY)).toBeLessThan(12);
  // Over the panel: what stands at the menu's middle is the menu
  const hit = document.elementFromPoint(menu.left + menu.width / 2, menu.top + menu.height / 2);
  expect(hit?.closest('[role="menu"]')).not.toBeNull();

  // Straight from one ring's menu to another's, as a GM right-clicks the next ring at once
  act(() => { fireEvent.keyDown(document.querySelector('[role="menu"]')!, { key: 'Escape' }); });
  act(() => { fireEvent.contextMenu(document.querySelector<HTMLElement>('.atlas-ring-tile__choose[aria-label="Stone"]')!, at); });
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1);
});
