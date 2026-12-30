import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { SideStage } from '../../src/ui/scan/book/SideStage';
import '../../styles/importer.scss';

const settle = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

let root: Root | null = null;
let host: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});

const token = (side: number): React.JSX.Element => React.createElement('div', { className: 'asi-book-token-art', style: { width: side, height: side } });
const row = (id: string): React.JSX.Element => React.createElement('div', { key: id, 'data-item': id, style: { height: 60 } }, React.createElement('button', { type: 'button' }, id), token(40));
const LIST = React.createElement('div', { className: 'list', style: { height: 300, overflow: 'auto' } }, ...Array.from({ length: 30 }, (_, at) => row(`row-${at}`)));
const ONE = React.createElement('div', null, React.createElement('button', { type: 'button' }, 'Back'), React.createElement('div', { style: { paddingLeft: 180 } }, token(120)));

function show(open: string | null): void {
  act(() => root?.render(React.createElement('div', { className: 'asi-importer', style: { display: 'grid', width: 320, height: 300 } }, React.createElement(SideStage, { open, list: LIST, one: ONE }))));
}

function mounted(): void {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  // Obsidian gives every element its window.
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  show(null);
}

const large = (): HTMLElement => host.querySelector<HTMLElement>('.asi-side-stage__side:nth-child(2) .asi-book-token-art')!;
const small = (): HTMLElement => host.querySelector<HTMLElement>('[data-item="row-3"] .asi-book-token-art')!;
const place = (element: Element): number[] => {
  const { left, top, width } = element.getBoundingClientRect();
  return [left, top, width].map(Math.round);
};
const near = (a: readonly number[], b: readonly number[], by: number): boolean => a.every((value, at) => Math.abs(value - (b[at] ?? NaN)) <= by);

describe('a thing opened in the place of its list', () => {
  it('has its token start where the list shows it and land in its own place, and brings it back there', async () => {
    mounted();
    const from = place(small());
    show('row-3');
    expect(near(place(large()), from, 3), JSON.stringify([place(large()), from])).toBe(true);
    await settle(500);
    const own = place(large());
    expect(near(own, from, 20)).toBe(false);
    show(null);
    expect(near(place(small()), own, 3), JSON.stringify([place(small()), own])).toBe(true);
    await settle(500);
    expect([place(small()), host.querySelectorAll('.asi-side-stage__side').length]).toEqual([from, 1]);
  });

  it('turns around from where it is, with no jump, where the user goes back at once', async () => {
    mounted();
    show('row-3');
    await settle(110);
    const flying = place(large());
    show(null);
    expect(near(place(small()), flying, 12), JSON.stringify([place(small()), flying])).toBe(true);
    await settle(500);
    expect(host.querySelectorAll('.asi-side-stage__side').length).toBe(1);
  });

  it('leaves the list scrolled as it was, out of reach meanwhile, and the focus with what shows', async () => {
    mounted();
    const list = host.querySelector<HTMLElement>('.list')!;
    list.scrollTop = 120;
    small().parentElement?.querySelector('button')?.focus();
    show('row-3');
    await settle(500);
    const side = list.parentElement!;
    expect([getComputedStyle(side).visibility, side.inert, document.activeElement?.textContent]).toEqual(['hidden', true, 'Back']);
    show(null);
    await settle(500);
    expect([list.scrollTop, getComputedStyle(side).visibility, document.activeElement?.textContent]).toEqual([120, 'visible', 'row-3']);
  });
});
