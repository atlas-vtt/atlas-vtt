// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { PanelChange } from '../../../src/app/ringPanel/ringPanelModel';
import { RingSidebar } from '../../../src/app/ringPanel/RingSidebar';
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';
import type { TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Every card's art is read as a figure on nothing: the opening shows what lies behind it.
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  readArtSurface: async () => ({ surface: 'see-through', copy: new Blob(), masks: { size: { width: 1, height: 1 }, alpha: { width: 1, height: 1, alpha: new Uint8Array([0]) }, cut: null } }),
}));

const libraries: RingLibrary[] = [];
afterEach(() => {
  cleanup();
  for (const library of libraries.splice(0)) library.destroy();
});

const card = (id: string, fields: Partial<TokenPreview>): TokenPreview => ({
  id, name: id, tags: [], showRing: true, file: new File(['art'], `${id}.png`), previewUrl: `blob:${id}`,
  imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: false, ...fields,
});

function Sidebar({ app, previews, first = previews[0], onChange = () => undefined }: { app: App; previews: readonly TokenPreview[]; first?: TokenPreview | undefined; onChange?: (change: PanelChange) => void }): React.JSX.Element {
  return <TooltipProvider><RingSidebar app={app} previews={previews} first={first} isEditing={false} inert={false} focus={0} onChange={onChange} /></TooltipProvider>;
}

/** The sidebar with `previews` selected, and what it asked to change. */
function sidebar(app: App, previews: readonly TokenPreview[], first = previews[0]): PanelChange[] {
  const asked: PanelChange[] = [];
  render(<Sidebar app={app} previews={previews} first={first} onChange={(change) => asked.push(change)} />);
  return asked;
}

it('stays without a selection, greyed out: it says to select a token first and changes nothing', async () => {
  const { app } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  const asked = sidebar(app, [], card('Imp', { isSelected: false }));
  const rings = screen.getByRole('radiogroup', { name: 'Rings' });
  expect(rings.getAttribute('aria-disabled')).toBe('true');
  for (const ring of screen.getAllByRole('radio')) fireEvent.click(ring);
  for (const swatch of ['Default', 'Red', 'None', 'Plum vellum', 'Picture…']) fireEvent.click(screen.getByRole('button', { name: swatch }));
  expect(asked).toEqual([]);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(document.body);
  act(() => { screen.getByRole('radio', { name: 'Iron' }).focus(); });
  expect((await screen.findByRole('tooltip')).textContent).toContain('Select a token first');
  cleanup();
  // With one selected the same clicks count
  const changes = sidebar(app, [card('Imp', {})]);
  fireEvent.click(screen.getByRole('radio', { name: 'Oak' }));
  fireEvent.click(screen.getByRole('button', { name: 'Red' }));
  expect(changes).toEqual([{ ring: 'atlas:oak' }, { colour: '#e93147' }]);
});

it('offers vellum while cards it has not read are selected, as one of them may show it', async () => {
  const { app } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  const load = vi.fn(async () => { throw new Error('unreadable'); });
  const unreadable = (id: string): TokenPreview => card(id, { file: Object.assign(new File(['x'], `${id}.webm`, { type: 'video/webm' }), { arrayBuffer: load }) });
  const { rerender } = render(<Sidebar app={app} previews={[unreadable('a'), unreadable('b')]} />);
  const plum = (): string | null => screen.getByRole('button', { name: 'Plum vellum' }).getAttribute('aria-disabled');
  await vi.waitFor(() => expect(plum()).toBe('true'));
  rerender(<Sidebar app={app} previews={[unreadable('a'), unreadable('b'), card('c', { isOptimizing: true, previewUrl: '' })]} />);
  expect(plum()).toBe('false');
});

it('reads each card\'s art once and only a few at a time, however often the cards change meanwhile', async () => {
  const { app } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  const loads: ((error: Error) => void)[] = [];
  const load = vi.fn(() => new Promise<ArrayBuffer>((_resolve, reject) => { loads.push(reject); }));
  const previews = Array.from({ length: 50 }, (_, index) => card(`film-${index}`, { file: Object.assign(new File(['x'], `${index}.webm`, { type: 'video/webm' }), { arrayBuffer: load }) }));
  const { rerender } = render(<Sidebar app={app} previews={previews} />);
  for (let converted = 1; converted < 10; converted++) rerender(<Sidebar app={app} previews={[...previews, ...Array.from({ length: converted }, (_, index) => card(`more-${index}`, {}))]} />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(load.mock.calls.length).toBeGreaterThan(0);
  expect(load.mock.calls.length).toBeLessThanOrEqual(6);
  // Closed, it loads none of those that waited for their turn.
  cleanup();
  const started = loads.length;
  for (const end of loads) end(new Error('closed'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(load.mock.calls.length).toBe(started);
});

it('shows a card\'s own custom colour in the colour picker after another card\'s', async () => {
  const { app } = createInMemoryApp();
  const { rerender } = render(<Sidebar app={app} previews={[card('Imp', { look: { colour: '#123456' } })]} />);
  const picker = (): string => screen.getByLabelText<HTMLInputElement>('Custom colour').value;
  expect(picker()).toBe('#123456');
  rerender(<Sidebar app={app} previews={[card('Orc', { look: { colour: '#654321' } })]} />);
  await vi.waitFor(() => expect(picker()).toBe('#654321'));
});

it('takes a picture dropped anywhere on it, its title too, as a ring', () => {
  const { app } = createInMemoryApp();
  const onWindow = vi.fn();
  render(<div onDrop={onWindow}><Sidebar app={app} previews={[card('Imp', {})]} /></div>);
  const title = screen.getByRole('heading', { name: 'Rings' });
  const dataTransfer = { types: ['Files'], files: [], items: [] };
  fireEvent.dragEnter(title, { dataTransfer });
  expect(screen.getByText('Drop to add rings')).toBeTruthy();
  fireEvent.drop(title, { dataTransfer });
  expect(onWindow).not.toHaveBeenCalled();
});

it('tells each card\'s background by that card\'s own art, also while another card\'s small copy is still being made', async () => {
  const { app } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  // The first card is still being converted and chose None; the second shows the vellum that comes by itself.
  const previews = [card('Ghost', { previewUrl: '', isOptimizing: true, look: { background: null } }), card('Imp', {})];
  sidebar(app, previews);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(screen.getByRole('button', { name: 'None' }).getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('button', { name: 'Vellum in the art\'s colour' }).getAttribute('aria-pressed')).toBe('false');
});

it('marks the vellum that comes by itself once the cards\' art is read as showing it', async () => {
  const { app } = createInMemoryApp();
  const library = RingLibrary.forApp(app);
  libraries.push(library);
  await library.load();
  sidebar(app, [card('Imp', {}), card('Wisp', {})]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(screen.getByRole('button', { name: 'Vellum in the art\'s colour' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('button', { name: 'None' }).getAttribute('aria-pressed')).toBe('false');
});
