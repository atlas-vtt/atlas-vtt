// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { updateSettingsRows } from '../../../src/app/updates/updateSettingsRows';
import { companions } from '../../../src/app/updates/companions/CompanionRegistry';
import { ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY, PartRecord } from '../../../src/app/updates/partRecords';
import { UpdatesStore, watchedParts } from '../../../src/app/updates/updatesStore';
import { UpdateWatch } from '../../../src/app/updates/UpdateWatch';
import type { UpdatesService } from '../../../src/app/updates/UpdatesService';

afterEach(() => companions.clear());

/** The status row over Atlas and Books, with what the next look finds published. */
function renderStatus() {
  const app = { plugins: { manifests: { 'atlas-books': { id: 'atlas-books', name: 'Books', author: '', version: '0.1.4' } } } } as unknown as App;
  createAtlasApi(app, () => app, '0.25.0').companions.signIn({ id: 'atlas-books', repository: 'atlas-vtt/atlas-books', needsApi: { major: 0, minor: 3 }, notes: [] });
  const published: Record<string, string> = {};
  const readPublished = vi.fn(async (part: { id: string }) => published[part.id] ?? null);
  const watch = new UpdateWatch({ parts: () => watchedParts('0.25.0', companions), readPublished, enabled: () => true, online: () => true, announced: { get: () => '99.0.0', raise: () => undefined }, announce: () => undefined });
  const storage = new Map<string, unknown>([[ATLAS_ACKNOWLEDGED_KEY, '0.25.0']]);
  const acknowledged = new PartRecord({ load: (key) => storage.get(key), save: (key, value) => { storage.set(key, value); } }, ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY);
  const store = new UpdatesStore({ installed: '0.25.0', bundle: { version: '0.25.0', releases: [] }, companions, watch, acknowledged, settings: { get: () => true, onChange: () => () => undefined } as never });
  const opened: Array<string | null> = [];
  const service = { open: (id: string | null = null) => { opened.push(id); } } as unknown as UpdatesService;
  let name = '';
  const controlEl = document.createElement('div');
  const setting = { controlEl, setName(next: string) { name = next; return setting; } };
  const row = updateSettingsRows({} as never, store, watch, service)[0]!;
  const cleanup = row.render(setting as never) as () => void;
  const button = (): HTMLButtonElement => controlEl.querySelector('button')!;
  return { published, readPublished, store, opened, cleanup, name: () => name, text: () => button().textContent, isFilled: () => button().classList.contains('btn--default'), click: () => button().click() };
}

describe('updates status row', () => {
  it('covers every part: Check now while all is current, View updates once updates wait', async () => {
    const row = renderStatus();
    expect([row.name(), row.text(), row.isFilled()]).toEqual(['Everything is up to date', 'Check now', false]);
    row.published['atlas-vtt'] = '0.26.0';
    row.published['atlas-books'] = '0.2.0';
    row.click();
    expect(row.text()).toBe('Checking…');
    await vi.waitFor(() => expect(row.name()).toBe('2 updates are ready'));
    expect(row.readPublished.mock.calls.map(([part]) => part.id)).toEqual(['atlas-vtt', 'atlas-books']);
    expect([row.text(), row.isFilled()]).toEqual(['View updates', true]);
    row.click();
    expect(row.opened).toEqual(['atlas-vtt']);
  });

  it('stops listening when the settings close', async () => {
    const row = renderStatus();
    row.published['atlas-vtt'] = '0.26.0';
    row.cleanup();
    row.click();
    await vi.waitFor(() => expect(row.store.getSnapshot().parts[0]!.status).toBe('waiting'));
    expect(row.name()).toBe('Everything is up to date');
  });
});
