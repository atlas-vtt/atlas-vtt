// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RingTileMenu, type OpenTileMenu } from '../../../src/app/ringPanel/RingTileMenu';
import { promptForText } from '../../../src/app/ui/textInputDialog';
import { runInBackground } from '../../../src/app/utils/backgroundTask';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

const askForTags = (): void => runInBackground(promptForText({ title: 'Tags', confirmLabel: 'Save', initialValue: '' }), 'Asking for tags');

function Tile(): React.JSX.Element {
  const [menu, setMenu] = useState<OpenTileMenu | null>(null);
  const open = (event: React.MouseEvent<HTMLElement>): void => setMenu({ at: { x: 5, y: 5 }, tile: event.currentTarget, entries: [{ type: 'item', label: 'Tags…', onClick: askForTags }] });
  return <><button onContextMenu={open}>Oak</button><RingTileMenu menu={menu} onClose={() => setMenu(null)} /></>;
}

const settled = (): Promise<void> => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 30); }));

it('leaves the keyboard with the question a row of a ring\'s menu opens', async () => {
  render(<Tile />);
  fireEvent.contextMenu(screen.getByText('Oak'));
  fireEvent.click(screen.getByText('Tags…'));
  await settled();
  expect(document.activeElement).toBe(screen.getByRole('textbox'));
});

it('gives the keyboard back to the ring when its menu closes with nothing chosen', async () => {
  render(<Tile />);
  fireEvent.contextMenu(screen.getByText('Oak'));
  await waitFor(() => expect(document.activeElement?.closest('[role="menu"]')).not.toBeNull());
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await settled();
  expect(document.activeElement).toBe(screen.getByText('Oak'));
});
