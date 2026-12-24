import '../setup/obsidianDom';
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { userEvent } from 'vitest/browser';
import { afterEach, expect, it } from 'vitest';
import css from '../../styles/main.scss?inline';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { RingPanel } from '../../src/app/ringPanel/RingPanel';
import { RingPopover } from '../../src/app/ringPanel/RingPopover';
import type { PanelValue } from '../../src/app/ringPanel/ringPanelModel';

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

const LOOK = { shown: { ring: null, colour: null, background: null, art: { picture: null, scale: 1, x: 0, y: 0 }, over: null, effects: [] }, pictureUrl: () => null };

function Host({ app, anchor }: { app: Parameters<typeof RingPanel>[0]['app']; anchor: HTMLElement }): React.JSX.Element {
  const [value, setValue] = useState<PanelValue>({ ring: 'atlas:oak', colour: null, background: undefined, over: false });
  return React.createElement(RingPopover, { anchor, label: 'Ring', onClose: () => undefined },
    React.createElement(RingPanel, { app, values: [value], look: LOOK, art: null, onChange: (change) => setValue((before) => ({ ...before, ...change })) }));
}

/** Where the panel and everything the GM can press in it stand. */
const places = (): string[] => {
  const panel = document.querySelector<HTMLElement>('.atlas-ring-panel')!;
  return [panel, ...panel.querySelectorAll<HTMLElement>('button, input')].map((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return `${element.className} ${[left, top, width, height].map(Math.round).join(' ')}`;
  });
};

const choose = async (ring: string): Promise<void> => {
  act(() => { document.querySelector<HTMLElement>(`.atlas-ring-tile__choose[aria-label="${ring}"]`)!.click(); });
  await new Promise((resolve) => setTimeout(resolve, 250));
};

/** Colour and Art once left the panel with the ring, and everything under the GM's pointer moved. */
it('moves nothing when the GM takes the ring off and puts one on again', async () => {
  document.head.appendChild(document.createElement('style')).textContent = css;
  const { app } = createInMemoryApp();
  const anchor = document.body.appendChild(document.createElement('button'));
  anchor.style.cssText = 'position: fixed; left: 300px; top: 200px; width: 120px; height: 32px';
  render(React.createElement(Host, { app, anchor }));
  await new Promise((resolve) => setTimeout(resolve, 250));
  const strip = (all: string[]): string[] => all.map((place) => place.replace(/ ?(atlas-look-swatch--(on|off)|atlas-active)/g, ''));
  const worn = strip(places());
  expect(worn.length).toBeGreaterThan(20);

  await choose('No ring');
  expect(document.querySelectorAll('.atlas-ring-panel__option--off')).toHaveLength(2);
  expect(strip(places())).toEqual(worn);
  const off = document.querySelector<HTMLElement>('.atlas-ring-panel__option--off .atlas-look-swatch')!;
  expect(Number(getComputedStyle(off).opacity)).toBeLessThan(0.5);
  // Nor does a greyed swatch grow under the pointer as one that can be chosen does
  await userEvent.hover(off);
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(strip(places())).toEqual(worn);

  await userEvent.unhover(off);
  await choose('Walnut');
  expect(document.querySelectorAll('.atlas-ring-panel__option--off')).toHaveLength(0);
  expect(strip(places())).toEqual(worn);
});
