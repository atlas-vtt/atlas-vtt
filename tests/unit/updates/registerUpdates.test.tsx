// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App, type Plugin } from 'obsidian';
import { registerUpdates } from '../../../src/app/updates/registerUpdates';
import { companions } from '../../../src/app/updates/companions/CompanionRegistry';
import { UpdatesModal } from '../../../src/app/updates/window/UpdatesModal';
import { ATLAS_ACKNOWLEDGED_KEY } from '../../../src/app/updates/partRecords';

const BUNDLE = { version: '0.25.0', releases: [{ version: '0.25.0', title: 'Rings', markdown: '## New\n\n- **Token rings:** One per token.' }] };
const opened: UpdatesModal[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // As Obsidian's Modal: open() calls onOpen, close() calls onClose.
  vi.spyOn(UpdatesModal.prototype, 'open').mockImplementation(function (this: UpdatesModal) { opened.push(this); this.onOpen(); });
  vi.spyOn(UpdatesModal.prototype, 'close').mockImplementation(function (this: UpdatesModal) { this.onClose(); });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  opened.splice(0);
  companions.clear();
});

/** Atlas's plugin object as `registerUpdates` uses it, after an update from 0.24.0 on this device. */
function atlas() {
  const app = new App();
  app.localStorage.set(ATLAS_ACKNOWLEDGED_KEY, '0.24.0');
  app.workspace = { onLayoutReady: () => undefined };
  const unloads: (() => void)[] = [];
  const plugin = { app, manifest: { version: '0.25.0' }, register: (cleanup: () => void) => { unloads.push(cleanup); }, registerInterval: (id: number) => id } as unknown as Plugin;
  const flags: Record<string, boolean> = { showChangelogOnUpdate: true, changelogMajorUpdatesOnly: false, checkForUpdates: false };
  const settings = { get: (name: string) => flags[name], set: (name: string, value: boolean) => { flags[name] = value; }, onChange: () => () => undefined };
  const updates = registerUpdates(plugin, settings as never, { existingInstallation: true, releaseBuild: true, bundle: BUNDLE });
  return { app, updates, flags, unload: () => { for (const cleanup of unloads.splice(0)) cleanup(); } };
}

it('opens the window after the round, draws the notes, and records them when it is closed', async () => {
  const { app, updates, flags } = atlas();
  updates.service.start();
  await act(async () => { vi.advanceTimersByTime(4000); });
  expect(opened).toHaveLength(1);
  const window = opened[0]!;
  expect(window.modalEl.classList.contains('atlas-updates-modal')).toBe(true);
  expect(window.contentEl.querySelector('h3')!.textContent).toBe('What’s new in Atlas');
  expect(window.contentEl.textContent).toContain('One per token.');
  await act(async () => { window.contentEl.querySelector<HTMLElement>('[role="switch"]')!.click(); });
  expect(flags.showChangelogOnUpdate).toBe(false);
  await act(async () => { [...window.contentEl.querySelectorAll('button')].find((button) => button.textContent === 'Close')!.click(); });
  expect(app.localStorage.get(ATLAS_ACKNOWLEDGED_KEY)).toBe('0.25.0');
  expect(window.contentEl.childElementCount).toBe(0);
});

it('closes the window without recording when Atlas unloads, and opens none after', async () => {
  const { app, updates, unload } = atlas();
  updates.service.start();
  await act(async () => { vi.advanceTimersByTime(4000); });
  await act(async () => { unload(); });
  expect(opened[0]!.contentEl.childElementCount).toBe(0);
  expect(app.localStorage.get(ATLAS_ACKNOWLEDGED_KEY)).toBe('0.24.0');
  updates.service.open();
  expect(opened).toHaveLength(1);
});

it('can open the window again after it failed to open once', () => {
  const { updates } = atlas();
  const failure = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(UpdatesModal.prototype.open).mockImplementationOnce(() => { throw new Error('no modal'); });
  updates.service.open();
  expect(failure).toHaveBeenCalledOnce();
  expect(updates.service.isOpen()).toBe(false);
  act(() => { updates.service.open(); });
  expect(opened).toHaveLength(1);
});
