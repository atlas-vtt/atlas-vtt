import '../setup/obsidianDom';
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { page } from 'vitest/browser';
import { afterEach, expect, it } from 'vitest';
import css from '../../styles/main.scss?inline';
import '../../src/app/appearance/appearance-choices.scss';
import { TokenRingRow } from '../../src/app/appearance/TokenRingRow';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { DiceColourStrip } from '../../src/app/react/components/command-palette/DiceColourStrip';
import { RINGS_IN_ROW } from '../../src/app/ringPanel/recentRings';
import { SettingsService } from '../../src/app/services/SettingsService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

const h = React.createElement;
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const box = (selector: string): DOMRect => all(selector)[0]!.getBoundingClientRect();
const settled = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 450));
const press = async (element: HTMLElement): Promise<void> => {
  act(() => { element.click(); });
  await settled();
};

/** The dice over the rings, as Appearance settings have them, in a panel `width` wide whose rings lie at `top`. */
async function show(width: number, top: number): Promise<SettingsService> {
  // Before the components' own sheets, as the build orders them.
  const sheet = document.createElement('style');
  sheet.textContent = css;
  document.head.prepend(sheet);
  await page.viewport(1300, 900);
  const { app } = createInMemoryApp();
  const settings = new SettingsService(app);
  const host = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  host.style.cssText = `position: fixed; left: 100px; top: ${top - 72}px; width: ${width}px`;
  render(h(TooltipProvider, null, h('div', { className: 'atlas-appearance-choices' },
    h('div', { className: 'atlas-appearance-dice' }, h(DiceColourStrip, { value: 'light', previews: null, onChange: () => undefined })),
    h(TokenRingRow, { app }))), { container: host });
  await settled();
  return settings;
}

it.each([900, 420])('stands from the left, each ring under a die, in a panel %i px wide whose dice go from edge to edge', async (width) => {
  await show(width, 300);
  const [dice, slots] = ['.atlas-dice-colour-strip__option', '.atlas-ring-row__slot'].map((part) => all(part).map((one) => one.getBoundingClientRect())) as [DOMRect[], DOMRect[]];
  expect(dice[0]!.left).toBeCloseTo(100, 0);
  expect(dice.at(-1)!.right).toBeCloseTo(100 + width, 0);
  slots.forEach((slot, index) => {
    expect(slot.left).toBeCloseTo(dice[index]!.left, 0);
    expect(slot.width).toBeCloseTo(dice[index]!.width, 0);
    expect(slot.top).toBe(slots[0]!.top);
  });
  // As many rings as there are dice but one, whose place the button takes.
  expect(all('.atlas-dice-colour-strip__option')).toHaveLength(RINGS_IN_ROW + 1);
  const ring = box('.atlas-ring-row .atlas-token-ring');
  expect(ring.width).toBeGreaterThan(dice[0]!.width * 0.75);
  expect(ring.height).toBeCloseTo(ring.width, 0);
});

it.each([['over', 600], ['under', 150]])('opens the panel %s the row, which stays in view, and a search moves nothing', async (side, top) => {
  const settings = await show(900, top);
  await press(all('.atlas-ring-row__more')[0]!);
  const [row, panel] = [box('.atlas-ring-row'), box('.atlas-ring-popover')];
  if (side === 'over') expect(panel.bottom).toBeLessThanOrEqual(row.top + 6);
  else expect(panel.top).toBeGreaterThanOrEqual(row.bottom - 6);

  const field = all('.atlas-ring-panel__search input')[0] as HTMLInputElement;
  const before = field.getBoundingClientRect().top;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'oak');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settled();
  expect(all('.atlas-ring-tile')).toHaveLength(1);
  expect(field.getBoundingClientRect().top).toBe(before);

  await press(all('.atlas-ring-tile__choose')[0]!);
  expect(settings.get('tokenRing')).toBe('atlas:oak');
  const first = all('.atlas-ring-row [role="radio"]').sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0]!;
  expect([first.getAttribute('aria-label'), first.getAttribute('aria-checked')]).toEqual(['Oak', 'true']);
});
