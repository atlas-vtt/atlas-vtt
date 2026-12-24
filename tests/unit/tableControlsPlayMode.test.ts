import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { followPlayerWindowWithPlayMode, restorePlayMode, setPlayMode } from '../../src/app/services/tableControls';
import { playerWindowStore } from '../../src/app/stores/playerWindowStore';
import { tableControlsStore } from '../../src/app/stores/tableControlsStore';

const told = vi.hoisted(() => [] as { text: string; act: () => void }[]);
vi.mock('../../src/app/ui/notice', () => ({
  showNotice: vi.fn(),
  showNoticeWithAction: (text: string, _action: string, act: () => void) => { told.push({ text, act }); },
}));

let stop: () => void;
const mode = (): string => tableControlsStore.getState().playMode;
const window = (isOpen: boolean): void => playerWindowStore.setState({ isOpen });
const table = (online: boolean): void => tableControlsStore.setState({ online });

beforeEach(() => {
  window(false);
  tableControlsStore.setState({ online: false, playMode: 'table' });
  stop = followPlayerWindowWithPlayMode();
  // Ending a table clears a choice made before it, so each test starts unchosen
  table(true);
  table(false);
  told.length = 0;
});
afterEach(() => stop());

it('starts a table with remote control while the player window is open, token control while it is not', () => {
  window(true);
  expect(mode()).toBe('remote');
  window(false);
  expect(mode()).toBe('table');
});

it('keeps what the GM chose before the table, and lets the window choose again once that table ends', () => {
  window(true);
  setPlayMode('table');
  window(false);
  window(true);
  expect(mode()).toBe('table');
  table(true);
  table(false);
  expect(mode()).toBe('remote');
});

it('leaves a running table\'s mode alone when the window opens or closes', () => {
  table(true);
  window(true);
  expect(mode()).toBe('table');
});

it('keeps a saved table\'s mode while it comes back', () => {
  restorePlayMode('remote');
  window(true);
  window(false);
  expect(mode()).toBe('remote');
});

it('tells the GM as a table starts with remotes for the open window\'s sake, with the way back', () => {
  window(true);
  expect(told).toEqual([]);
  table(true);
  expect(told.map(({ text }) => text)).toEqual(['Phones are remotes, because the player window is open.']);
  told[0]?.act();
  expect(mode()).toBe('table');
});

it('tells nothing where the GM chose remotes, a saved table brings them back, or players get their own maps', () => {
  table(true);
  table(false);
  setPlayMode('remote');
  table(true);
  table(false);
  restorePlayMode('remote');
  table(true);
  expect(told).toEqual([]);
});
