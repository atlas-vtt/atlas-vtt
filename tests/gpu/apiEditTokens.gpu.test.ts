import '../setup/obsidianDom';
import { act } from 'react';
import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { View, WorkspaceLeaf, type App } from 'obsidian';
import css from '../../styles/main.scss?inline';
import { createAtlasApi } from '../../src/app/api/atlasApi';
import type { AtlasApi, EditedTokens } from '../../src/app/api/apiTypes';
import { releaseOverlayHosts } from '../../src/app/api/viewOverlay';
import { ATLAS_VIEW_TYPE } from '../../src/app/atlasViewType';
import { AssetService } from '../../src/app/services/AssetService';
import { removeHostedDialogs } from '../../src/app/statblocks/editor/hostedDialog';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('events', async () => import('eventemitter3'));

/** The token editor as a plugin opens it over its own panel, in a real browser: what lies on top, who gets Escape, and the card of art framed closely. */

/** Obsidian's own rules for a tab's leaf and the view in it (app.css). */
const LEAF = `
  .workspace-leaf { display: flex; flex-direction: column; position: relative; contain: strict; overflow: hidden; isolation: isolate; width: 100vw; height: 100vh; }
  .workspace-leaf-content { width: 100%; height: 100%; overflow: hidden; position: relative; display: flex; flex-direction: column; }
  body { margin: 0; --background-primary: #202020; --background-secondary: #181818; --text-normal: #ddd; --font-ui-small: 13px; --font-ui-smaller: 12px; --input-height: 30px; }
`;
beforeAll(() => { document.head.appendChild(document.createElement('style')).textContent = LEAF + css; });

const stops: (() => void)[] = [];
beforeEach(async () => { await page.viewport(1500, 940); Reflect.set(AssetService, 'instance', null); });
afterEach(() => {
  act(() => { removeHostedDialogs(); });
  releaseOverlayHosts();
  for (const stop of stops.splice(0)) stop();
  document.body.replaceChildren();
});

/** Atlas with a map in the active tab, its vault's pictures loading from blob addresses. */
async function atlas(): Promise<{ api: AtlasApi; app: App; collection: string; load: () => Promise<void> }> {
  const { app, files } = createInMemoryApp();
  const leaf = new WorkspaceLeaf();
  const view = new View(leaf);
  view.getViewType = () => ATLAS_VIEW_TYPE;
  view.containerEl.className = 'workspace-leaf-content';
  leaf.view = view;
  Object.assign(leaf, { loadIfDeferred: () => Promise.resolve() });
  document.body.createDiv({ cls: 'workspace-leaf mod-active' }).appendChild(view.containerEl);
  Object.assign(app.workspace, {
    getActiveViewOfType: () => view, getLeavesOfType: (type: string) => (type === ATLAS_VIEW_TYPE ? [leaf] : []), revealLeaf: () => Promise.resolve(), setActiveLeaf: () => undefined,
  });
  const urls = new Map<string, string>();
  vi.mocked(app.vault.getResourcePath).mockImplementation((file) => urls.get(file.path) ?? '');
  stops.push(() => { for (const url of urls.values()) URL.revokeObjectURL(url); });
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  const load = async (): Promise<void> => {
    for (const path of files.keys()) if (path.startsWith('atlas-vtt/assets/')) urls.set(path, URL.createObjectURL(new Blob([await app.vault.readBinary(app.vault.getFileByPath(path)!)])));
  };
  return { api: createAtlasApi(app, () => app, '1.0.0'), app, collection, load };
}

/** A figure 300 by 540 on nothing, which framed on its head is as long as whole art may be: a red head at its top, a blue body, green feet. */
async function figure(): Promise<{ image: ArrayBuffer; whole: ArrayBuffer }> {
  const canvas = new OffscreenCanvas(300, 540);
  const context = canvas.getContext('2d')!;
  for (const [colour, from, to] of [['#ff2000', 0, 180], ['#2040ff', 180, 450], ['#00c040', 450, 540]] as const) {
    context.fillStyle = colour;
    context.fillRect(60, from, 180, to - from);
  }
  const square = new OffscreenCanvas(200, 200);
  square.getContext('2d')!.drawImage(canvas, -50, 0);
  const png = async (from: OffscreenCanvas): Promise<ArrayBuffer> => (await from.convertToBlob({ type: 'image/png' })).arrayBuffer();
  return { image: await png(square), whole: await png(canvas) };
}

const editor = (): HTMLElement | null => document.querySelector('[data-token-creator]');

async function openEditor(api: AtlasApi, ids: readonly string[]): Promise<{ readonly answer: Promise<EditedTokens> }> {
  let answer!: Promise<EditedTokens>;
  await act(async () => { answer = api.assetManager.editTokens(ids); });
  await expect.poll(() => document.querySelectorAll('.atlas-token-card__look').length).toBe(ids.length);
  // Its enter motion.
  await new Promise((resolve) => setTimeout(resolve, 400));
  return { answer };
}

describe('the token editor over a plugin\'s panel', () => {
  it('covers it, takes Escape for itself alone, and leaves the GM where they were', async () => {
    const { api, collection, load } = await atlas();
    const { image, whole } = await figure();
    const frame = { x: 1 / 6, y: 0, side: 2 / 3 };
    const ids: string[] = [];
    for (const name of ['Orc', 'Ogre']) ids.push((await api.libraryTokens.create({ collectionId: collection, name, image, whole: { image: whole, frame } })).id);
    await load();

    // A full panel as the book's: over the whole view, closing on an Escape nothing else took.
    const host = (await api.views.overlayHost())!;
    host.setModal(true);
    const panel = host.el.createDiv({ attr: { style: 'position: absolute; inset: 0; background: #402060; z-index: 100000; pointer-events: auto;' } });
    const button = panel.createEl('button', { text: 'Make tokens' });
    const closed = vi.fn();
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape' && !event.defaultPrevented) closed(); };
    document.addEventListener('keydown', onKey);
    stops.push(() => document.removeEventListener('keydown', onKey));
    button.focus();

    const { answer } = await openEditor(api, ids);
    for (const [x, y] of [[5, 5], [750, 470], [1495, 935], [400, 200]] as const) expect(document.elementFromPoint(x, y)?.closest('[data-token-creator]'), `${x}, ${y}`).toBe(editor());
    expect(editor()!.contains(document.activeElement)).toBe(true);
    expect([...document.querySelectorAll('.atlas-token-card__check')].map((check) => check.getAttribute('aria-checked'))).toEqual(['true', 'true']);
    expect(document.querySelector('.atlas-asset-manager-modal')).toBeNull();

    // Escape in the middle of a name, as the GM would press it.
    await userEvent.click(document.querySelector('.atlas-token-card__name')!);
    await userEvent.keyboard('{Escape}');
    await expect(answer).resolves.toEqual({ saved: false });
    await expect.poll(editor).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    expect(panel.isConnected).toBe(true);
    await expect.poll(() => document.activeElement).toBe(button);
    expect(document.elementFromPoint(750, 470)).toBe(panel);

    // The next Escape is the panel's.
    await userEvent.keyboard('{Escape}');
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('shows art framed on its head as framed, zooms out to the whole figure, and saves it', async () => {
    const { api, app, collection, load } = await atlas();
    const { image, whole } = await figure();
    const { id } = await api.libraryTokens.create({ collectionId: collection, name: 'Orc', image, whole: { image: whole, frame: { x: 1 / 6, y: 0, side: 2 / 3 } } });
    await load();
    const { answer } = await openEditor(api, [id]);

    /** The share of the card's token that is red, blue and green. */
    const shares = async (): Promise<{ red: number; blue: number; green: number }> => {
      const shot = await page.elementLocator(document.querySelector<HTMLElement>('.atlas-token-card__look')!).screenshot({ save: false });
      const picture = new Image();
      picture.src = `data:image/png;base64,${shot}`;
      await picture.decode();
      const context = new OffscreenCanvas(200, 200).getContext('2d')!;
      context.drawImage(picture, 0, 0, 200, 200);
      const { data } = context.getImageData(0, 0, 200, 200);
      const seen = { red: 0, blue: 0, green: 0 };
      for (let o = 0; o < data.length; o += 4) {
        const [r, g, b] = [data[o]!, data[o + 1]!, data[o + 2]!];
        if (r > 150 && g < 90 && b < 90) seen.red++;
        else if (b > 150 && r < 110 && g < 120) seen.blue++;
        else if (g > 130 && r < 90 && b < 130) seen.green++;
      }
      return { red: seen.red / 40_000, blue: seen.blue / 40_000, green: seen.green / 40_000 };
    };
    const framed = await shares();
    expect(framed.red).toBeGreaterThan(0.3);
    expect(framed.green).toBe(0);

    const out = [...document.querySelectorAll<HTMLButtonElement>('.atlas-token-card__zoom-btn')][0]!;
    for (let press = 0; press < 60 && !out.disabled; press++) await act(async () => { out.click(); });
    expect(out.disabled).toBe(true);
    // The head stays in the ring; its feet lie past it, which a drag brings in: the figure is all there.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const small = await shares();
    expect(small.red).toBeGreaterThan(0.005);
    expect(small.blue).toBeGreaterThan(0.02);
    const art = document.querySelector('.atlas-token-card__image')!;
    const box = art.getBoundingClientRect();
    const drag = (type: string, y: number): boolean => art.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: box.x + box.width / 2, clientY: y }));
    HTMLElement.prototype.setPointerCapture = () => undefined;
    await act(async () => { drag('pointerdown', box.y + box.height / 2); drag('pointermove', box.y + box.height * 0.27); drag('pointerup', box.y + box.height * 0.27); });
    await new Promise((resolve) => setTimeout(resolve, 500));
    const all = await shares();
    for (const share of Object.values(all)) expect(share).toBeGreaterThan(0.005);

    const before = (await AssetService.getInstance(app).getAssetById(id)) as { look?: { art?: { picture: string; scale: number } } };
    await userEvent.click(document.querySelector<HTMLButtonElement>('.atlas-token-creator__actions button:last-child')!);
    await expect(answer).resolves.toEqual({ saved: true });
    const { look } = (await AssetService.getInstance(app).getAssetById(id)) as typeof before;
    expect(look!.art!.picture).toBe(before.look!.art!.picture);
    expect(look!.art!.scale).toBeLessThan(1);
  });

  it('makes a token in the token creator as libraryTokens.create would, once Create is pressed', async () => {
    const { api, app, collection } = await atlas();
    const { image, whole } = await figure();
    // Framed on its head, on its middle, and so closely that the figure is longer than a token holds.
    const frames = [{ x: 1 / 6, y: 0, side: 2 / 3 }, { x: 0.2, y: 0.6, side: 0.6 }, { x: 0.35, y: 0.1, side: 0.3 }];
    const tokens = [...frames.map((frame, at) => ({ name: `Orc ${at}`, image, whole: { image: whole, frame }, tags: ['Deep Dwellers'] })), { name: 'Square', image }, { name: 'Ringless', image, whole: { image: whole, frame: frames[0]! }, look: { ring: null } }];
    let answer!: ReturnType<AtlasApi['assetManager']['createTokens']>;
    await act(async () => { answer = api.assetManager.createTokens(tokens, collection); });
    await expect.poll(() => document.querySelectorAll('.atlas-token-card__look').length).toBe(tokens.length);
    const assets = AssetService.getInstance(app);
    expect(await assets.getTokenAssets()).toEqual([]);
    await expect.poll(() => document.querySelector<HTMLButtonElement>('.atlas-token-creator__actions button:last-child')!.disabled).toBe(false);
    await userEvent.click(document.querySelector<HTMLButtonElement>('.atlas-token-creator__actions button:last-child')!);
    const made = await answer;
    expect(made.map((token) => token?.name)).toEqual(tokens.map(({ name }) => name));

    type Stored = { look?: { art?: { scale: number; x: number; y: number }; background?: unknown; depth?: unknown }; tags: string[]; showRing?: boolean };
    const stored = async (id: string): Promise<Stored> => (await assets.getAssetById(id)) as Stored;
    for (const [at, token] of tokens.entries()) {
      const direct = await stored((await api.libraryTokens.create({ ...token, collectionId: collection })).id);
      const creator = await stored(made[at]!.id);
      const art = ({ look, tags, showRing }: Stored): unknown => ({ tags, showRing, vellum: look?.background !== undefined });
      expect(art(creator), token.name).toEqual(art(direct));
      if (!('whole' in token)) continue;
      for (const part of ['scale', 'x', 'y'] as const) expect(creator.look!.art![part], `${token.name} ${part}`).toBeCloseTo(direct.look!.art![part], 3);
    }
  });
});
