// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { RingPanel, type VellumArt } from '../../../src/app/ringPanel/RingPanel';
import { RingPopover } from '../../../src/app/ringPanel/RingPopover';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { portraitPictureUrl } from '../../../src/app/tokenLooks/portraitLook';
import type { PanelChange, PanelValue } from '../../../src/app/ringPanel/ringPanelModel';

const FOLDER = 'atlas-vtt/rings';
const ringFile = (id: string, name: string, tags: string[] = []): string =>
  JSON.stringify({ format: 1, id, name, tags, picture: `${id}.webp`, opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2, colouring: 'recolour' });

const libraries: RingLibrary[] = [];
afterEach(() => {
  cleanup();
  document.getElementById('opener')?.remove();
  for (const library of libraries.splice(0)) library.destroy();
});

async function appWithRings(): Promise<ReturnType<typeof createInMemoryApp>['app']> {
  const vault = createInMemoryApp({ files: {
    [`${FOLDER}/ring_fire.json`]: ringFile('ring_fire', 'Embers', ['fire']), [`${FOLDER}/ring_fire.webp`]: 'f',
    [`${FOLDER}/ring_bone.json`]: ringFile('ring_bone', 'Bone crown', ['undead']), [`${FOLDER}/ring_bone.webp`]: 'b',
  } });
  const library = RingLibrary.forApp(vault.app);
  libraries.push(library);
  await library.load();
  return vault.app;
}

/** The button the panel opened from, in the document before the panel renders, as a ring button is. */
function opener(): HTMLElement {
  const existing = document.getElementById('opener');
  if (existing) return existing;
  const button = document.body.appendChild(document.createElement('button'));
  button.id = 'opener';
  return button;
}

const value = (fields: Partial<PanelValue> = {}): PanelValue => ({ ring: undefined, colour: null, background: undefined, over: false, ...fields });
const look = { shown: resolveShownLook({}, null, 'atlas:iron', shownBuiltInRing), pictureUrl: portraitPictureUrl };

function Harness({ app, values, wholeArt = true, onWholeArtNeeded, onClose = () => undefined, vellumArt }: {
  app: Parameters<typeof RingPanel>[0]['app'];
  vellumArt?: VellumArt;
  values: PanelValue[];
  wholeArt?: boolean;
  onWholeArtNeeded?: () => void;
  onClose?: () => void;
}): React.JSX.Element {
  const [changes, setChanges] = useState<PanelChange[]>([]);
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button">Elsewhere</button>
      <output data-testid="changes">{JSON.stringify(changes)}</output>
      {open && (
        <RingPopover anchor={opener()} label="Ring" onClose={() => { setOpen(false); onClose(); }}>
          <RingPanel app={app} values={values} look={look} art={null} onChange={(change) => setChanges((all) => [...all, change])} wholeArt={wholeArt} onWholeArtNeeded={onWholeArtNeeded} {...(vellumArt && { vellumArt })} />
        </RingPopover>
      )}
    </>
  );
}

const changes = (): PanelChange[] => JSON.parse(screen.getByTestId('changes').textContent ?? '[]') as PanelChange[];
const tiles = (): string[] => within(screen.getByRole('radiogroup', { name: 'Rings' })).getAllByRole('radio').map((tile) => tile.getAttribute('aria-label') ?? '');
const tile = (name: string): HTMLElement => within(screen.getByRole('radiogroup', { name: 'Rings' })).getByRole('radio', { name });

describe('the ring panel', () => {
  it('offers "No ring" first, then the built-in rings, then the vault\'s own, and marks the one the token wears', async () => {
    const app = await appWithRings();
    render(<Harness app={app} values={[value()]} />);
    expect(tiles()).toEqual(['No ring', 'Stone', 'Slim stone', 'Walnut', 'Slim walnut', 'Oak', 'Bone crown', 'Embers']);
    // A token without a choice wears the default ring, iron here
    expect(tile('Stone').getAttribute('aria-checked')).toBe('true');
    expect(within(screen.getByRole('radiogroup', { name: 'Rings' })).getAllByRole('radio').filter((one) => one.getAttribute('aria-checked') === 'true')).toHaveLength(1);
  });

  it('finds rings by name and tag as the GM types', async () => {
    const app = await appWithRings();
    render(<Harness app={app} values={[value()]} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search rings' }), { target: { value: 'undead' } });
    expect(tiles()).toEqual(['Bone crown']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search rings' }), { target: { value: 'slim' } });
    expect(tiles()).toEqual(['Slim stone', 'Slim walnut']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search rings' }), { target: { value: 'nothing like it' } });
    expect(screen.getByText('No ring matches.')).toBeTruthy();
  });

  it('tells a click at once, and only what was touched', async () => {
    const app = await appWithRings();
    // Art still being read: vellum is offered until it turns out that none of it shows through.
    const reading: VellumArt = { tokens: [{ source: { key: 'art-being-read', load: () => new Promise(() => undefined) }, shown: () => look.shown }], cutsPaper: true };
    render(<Harness app={app} values={[value({ ring: 'ring_fire', colour: '#e93147' })]} vellumArt={reading} />);
    fireEvent.click(tile('Oak'));
    fireEvent.click(screen.getByRole('button', { name: 'Sage' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Overflow' }));
    fireEvent.click(tile('No ring'));
    expect(changes()).toEqual([{ ring: 'atlas:oak' }, { vellum: '#93a07c' }, { over: true }, { ring: null }]);
  });

  it('says "mixed" by marking nothing where the tokens differ', async () => {
    const app = await appWithRings();
    render(<Harness app={app} values={[value({ ring: 'atlas:oak' }), value({ ring: 'ring_bone' })]} />);
    expect(within(screen.getByRole('radiogroup', { name: 'Rings' })).getAllByRole('radio').filter((one) => one.getAttribute('aria-checked') === 'true')).toHaveLength(0);
  });

  it('keeps every row in its place without a ring, where colour and art are greyed out, say why and change nothing', async () => {
    const app = await appWithRings();
    const rows = (): string[] => [...document.querySelectorAll('.atlas-ring-panel__option-label')].map((label) => label.textContent ?? '');
    const colours = (): HTMLElement[] => ['Default', 'Red', 'Purple'].map((name) => screen.getByRole('button', { name }));
    const art = (): HTMLElement[] => ['Cropped', 'Overflow'].map((name) => screen.getByRole('radio', { name }));
    const off = (elements: HTMLElement[]): boolean[] => elements.map((element) => element.getAttribute('aria-disabled') === 'true');
    const { unmount } = render(<Harness app={app} values={[value({ ring: 'atlas:oak' })]} />);
    expect(rows()).toEqual(['Colour', 'Background', 'Art', 'Depth']);
    expect(off([...colours(), ...art()])).toEqual([false, false, false, false, false]);
    unmount();

    render(<Harness app={app} values={[value({ ring: null })]} onWholeArtNeeded={() => { throw new Error('asked for a picture without a ring'); }} wholeArt={false} />);
    expect(rows()).toEqual(['Colour', 'Background', 'Art', 'Depth']);
    expect(off([...colours(), ...art()])).toEqual([true, true, true, true, true]);
    const custom = within(screen.getByRole('group', { name: 'Colour' })).getByLabelText('Custom colour');
    fireEvent.change(custom, { target: { value: '#123456' } });
    for (const element of [...colours(), ...art()]) fireEvent.click(element);
    expect(changes()).toEqual([]);
    // The background shows without a ring too
    fireEvent.click(screen.getByRole('button', { name: 'None' }));
    // So does depth: a figure without a ring stands over the map.
    fireEvent.click(screen.getByRole('radio', { name: '3D' }));
    expect(changes()).toEqual([{ background: null }, { depth: true }]);

    act(() => { colours()[1]!.focus(); });
    expect((await screen.findByRole('tooltip')).textContent).toContain('No ring selected');
    act(() => { art()[0]!.focus(); });
    expect((await screen.findByRole('tooltip')).textContent).toContain('No ring selected');
  });

  it('closes on Escape and on a press outside, but not on a press inside', async () => {
    const app = await appWithRings();
    const onClose = vi.fn();
    render(<Harness app={app} values={[value()]} onClose={onClose} />);
    fireEvent.pointerDown(tile('Oak'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(tile('Stone'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();

    cleanup();
    const second = vi.fn();
    render(<Harness app={app} values={[value()]} onClose={second} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('is worked with the keyboard: the chosen tile takes focus, arrows move it, Enter chooses', async () => {
    const app = await appWithRings();
    render(<Harness app={app} values={[value({ ring: 'atlas:iron' })]} />);
    expect(document.activeElement).toBe(tile('Stone'));
    fireEvent.keyDown(tile('Stone'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tile('Slim stone'));
    fireEvent.keyDown(tile('Slim stone'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(tile('Bone crown'));
    fireEvent.keyDown(tile('Bone crown'), { key: 'Home' });
    expect(document.activeElement).toBe(tile('No ring'));
    // One tab stop: the tile that has focus
    expect(tile('No ring').tabIndex).toBe(0);
    expect(tile('Stone').tabIndex).toBe(-1);
    // A native button: Enter clicks it
    fireEvent.click(document.activeElement!);
    expect(changes()).toEqual([{ ring: null }]);
    // From the search field, the arrow down leads into the tiles
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search rings' }), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(tile('No ring'));
  });

  it('asks for the picture again where a token without its whole art should rise over its ring', async () => {
    const app = await appWithRings();
    const needed = vi.fn();
    render(<Harness app={app} values={[value({ ring: 'atlas:iron' })]} wholeArt={false} onWholeArtNeeded={needed} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Overflow' }));
    expect(needed).toHaveBeenCalledTimes(1);
    expect(changes()).toEqual([]);
  });

  it('gives built-in rings only "Use for new tokens", and the vault\'s own rings rename in place', async () => {
    const app = await appWithRings();
    render(<Harness app={app} values={[value()]} />);
    fireEvent.contextMenu(tile('Oak'));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Use for new tokens']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.contextMenu(tile('Embers'));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Use for new tokens', 'Rename', 'Tags', 'Adjust opening', 'Delete']);
    act(() => { fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' })); });
    const field = screen.getByRole('textbox', { name: 'Rename' });
    fireEvent.change(field, { target: { value: 'Coals' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await act(async () => { await RingLibrary.forApp(app).flush(); });
    expect(RingLibrary.forApp(app).get('ring_fire')?.ring.name).toBe('Coals');
    expect(tiles()).toContain('Coals');
    // The dialog stays open: Enter and Escape in the name field are the field's.
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('shows "No ring" as the ring button\'s crossed circle where there is no art to show bare', async () => {
    const app = await appWithRings();
    render(<Harness app={app} values={[value()]} />);
    expect(tile('No ring').querySelector('.atlas-ring-button__none')).not.toBeNull();
    expect(tile('No ring').querySelector('.atlas-token-portrait')).toBeNull();
    // Every ring shows itself without art
    expect(tile('Oak').querySelector('.atlas-token-portrait .atlas-token-ring')).not.toBeNull();
    expect(tile('Oak').querySelector('img')).toBeNull();
  });
});
