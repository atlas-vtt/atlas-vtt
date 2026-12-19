import '../setup/obsidianDom';
import '../../styles/main.scss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import type { App } from 'obsidian';
import { AssetService } from '../../src/app/services/AssetService';
import { GlobalAssetManagerService } from '../../src/app/services/GlobalAssetManagerService';
import { SettingsService } from '../../src/app/services/SettingsService';
import { tabFolderPath } from '../../src/app/packages/components/asset-manager/utils/assetFolders';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useOptionalAtlasStore: (_selector: unknown, fallback: unknown) => fallback,
}));

/** The Obsidian variables the manager's sizes come from, at their default values. */
const OBSIDIAN = `
  body { margin: 0; --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; --font-medium: 500; --font-normal: 400;
    --radius-s: 4px; --radius-m: 8px; --radius-l: 12px; --font-interface: sans-serif; background: #1e1e1e; color: #dadada;
    --background-secondary: #262626; --interactive-accent: #8a5cf5; --background-primary: #1e1e1e; --background-modifier-border: #363636; --background-modifier-hover: #2a2a2a; --interactive-normal: #2a2a2a; --interactive-accent-hover: #9d75f7; --text-on-accent: #fff; --font-ui-medium: 15px; --text-normal: #dadada; --text-muted: #a3a3a3; --text-faint: #666; --divider-color: #363636; }
`;

const TOKENS = 300;
/** The names an import just added: 35 of them, from the 241st card on. */
const NAMED = Array.from({ length: 35 }, (_, index) => 241 + index);
const nameOf = (n: number): string => `Creature ${n}`;
const idOf = (n: number): string => `token-${n}`;

let manager: GlobalAssetManagerService | null = null;
const style = document.createElement('style');

/**
 * A collection of `TOKENS` tokens, stored in the reverse of the grid's order (the grid sorts by name), and the default
 * collection with tokens of its own, so the manager can be left in another collection. `folderOf` names the folder a
 * token of the collection lies in; none for the top level.
 */
async function library(folderOf: (n: number) => string | null = () => null): Promise<{ app: App; bestiary: string }> {
  AssetService.resetInstance();
  const { app } = createInMemoryApp();
  await new SettingsService(app).initialize();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const bestiary = (await assets.createCollection('Bestiary')).id;
  const token = (collection: string, n: number, id = idOf(n)) => {
    const folder = collection === bestiary ? folderOf(n) : null;
    return { id, name: nameOf(n), collection, tags: [], imagePath: `${tabFolderPath(collection, 'tokens')}/${folder ? `${folder}/` : ''}${nameOf(n)}.png` };
  };
  for (const folder of new Set(Array.from({ length: TOKENS }, (_, index) => folderOf(index + 1)))) {
    if (folder) await app.vault.createFolder(`${tabFolderPath(bestiary, 'tokens')}/${folder}`);
  }
  await assets.addTokenAssets(Array.from({ length: TOKENS }, (_, index) => token(bestiary, TOKENS - index)));
  await assets.addTokenAssets(Array.from({ length: 20 }, (_, index) => token(assets.getDefaultCollectionId(), 1000 + index, `other-${index}`)));
  return { app, bestiary };
}

const scroller = (): HTMLElement | null => document.querySelector<HTMLElement>('.atlas-asset-manager-content');
const card = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`.atlas-asset-grid-virtual [data-asset-id="${id}"]`);

/** Where the card `id` stands in the view, in row pitches from the view's top; null while it is not mounted. */
function rowsFromTop(id: string): number | null {
  const view = scroller();
  const found = card(id);
  if (!view || !found) return null;
  const cell = found.getBoundingClientRect();
  return (cell.top - view.getBoundingClientRect().top) / cell.height;
}

/** Waits for the window's opening and the grid's staging to settle. */
async function settled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 900));
}

/** The first named card in the grid's order stands at the top of the view, a row of room above it at most. */
async function expectLandedOnNamed(): Promise<void> {
  const first = idOf(Math.min(...NAMED));
  await expect.poll(() => rowsFromTop(first), { timeout: 5000 }).not.toBeNull();
  await settled();
  const rows = rowsFromTop(first)!;
  expect(rows, `first named card ${rows.toFixed(2)} rows from the view's top`).toBeGreaterThanOrEqual(-0.05);
  expect(rows).toBeLessThanOrEqual(1.5);
  expect(document.querySelector('.atlas-selection-info__text')?.textContent).toMatch(/^35 /);
  const mounted = [...document.querySelectorAll<HTMLElement>('.atlas-asset-grid-virtual [data-asset-id]')];
  for (const shown of mounted) {
    const named = NAMED.map(idOf).includes(shown.dataset.assetId!);
    expect(shown.getAttribute('aria-selected'), shown.dataset.assetId).toBe(named ? 'true' : 'false');
  }
}

/** The ids as an import lists them: not in the grid's order. */
const importOrder = (): string[] => [...NAMED].reverse().map((n, index) => (index % 2 ? n : NAMED[NAMED.length - 1 - index]!)).map(idOf);

async function open(app: App, tab: 'tokens' | 'maps', show?: { ids: string[] }): Promise<void> {
  manager ??= new GlobalAssetManagerService(app);
  manager.open(tab, show);
}

async function close(): Promise<void> {
  manager?.close();
  await new Promise((resolve) => setTimeout(resolve, 500));
}

describe('assetManager.open with tokens to show, in a real layout', { timeout: 30_000 }, () => {
  beforeEach(async () => {
    await page.viewport(1280, 800);
    style.textContent = OBSIDIAN;
    document.head.append(style);
    document.body.addClass('theme-dark');
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  });

  afterEach(async () => {
    await close();
    manager = null;
    style.remove();
    document.querySelectorAll('.atlas-portal-host').forEach((host) => host.remove());
    AssetService.resetInstance();
  });

  it('lands on the named tokens when it opens from closed', async () => {
    const { app } = await library();
    await open(app, 'tokens', { ids: importOrder() });
    await expectLandedOnNamed();
    await page.screenshot({ path: '__screenshots__/asset-manager/show-tokens.png' });
  });

  it('lands on them when it was left on another tab and collection', async () => {
    const { app } = await library();
    await open(app, 'maps');
    await settled();
    await close();
    await open(app, 'tokens', { ids: importOrder() });
    await expectLandedOnNamed();
  });

  it('lands on them when it was left scrolled elsewhere in the same collection', async () => {
    const { app } = await library();
    await open(app, 'tokens', { ids: [idOf(30)] });
    await settled();
    scroller()!.scrollTop = 1200;
    await settled();
    await close();
    await open(app, 'tokens', { ids: importOrder() });
    await expectLandedOnNamed();
  });

  it('lands on them when it is already open', async () => {
    const { app } = await library();
    await open(app, 'tokens', { ids: [idOf(5)] });
    await settled();
    await open(app, 'tokens', { ids: importOrder() });
    await expectLandedOnNamed();
  });

});
