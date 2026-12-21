import '../setup/obsidianDom';
import React from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { ViewStoreProvider } from '../../src/app/react/ViewStoreContext';
import { InitiativeTracker } from '../../src/app/react/components/InitiativeTracker';
import { SettingsService } from '../../src/app/services/SettingsService';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { createDefaultInitiativeState, type InitiativeEntry } from '../../src/app/types/initiativeTypes';
import type { Character } from '../../src/app/types';
import { artInsetOf, withArtViewBox } from '../../src/app/initiative/art/artInset';
import { renderPlayerInitiative } from '../../src/app/services/playerInitiativeView';
import { playersListOf } from '../helpers/playersInitiative';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const THEME = `body { margin: 0; font: 13px/1.5 sans-serif; --background-primary: #1e1e1e; --background-secondary: #262626; --background-modifier-border: #363636;
  --text-normal: #dadada; --text-muted: #b3b3b3; --text-faint: #777; --interactive-accent: #7f6df2; --radius-s: 4px; --radius-m: 8px; --radius-l: 12px; --mono-100: #fff; --mono-0: #000; }`;
const SHOTS = '__screenshots__/init-framed-art';

/** A token's art: a round token on a transparent ground (its frame drawn at the disc's rim), or a square that fills its image. */
async function tokenArt(round: boolean): Promise<Blob> {
  const canvas = new OffscreenCanvas(200, 200);
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#2c4a6b';
  if (round) {
    pen.beginPath();
    pen.arc(100, 100, 100, 0, Math.PI * 2);
    pen.fill();
  } else {
    pen.fillRect(0, 0, 200, 200);
  }
  // The face, inside the square in the disc
  pen.fillStyle = '#e6c9a8';
  pen.beginPath();
  pen.arc(100, 95, 40, 0, Math.PI * 2);
  pen.fill();
  return canvas.convertToBlob({ type: 'image/png' });
}

/** The token's art in a vault of its own, under a path of its own: measures are kept by path and change, and every test vault's first file has the same change. */
interface Art { readonly app: ReturnType<typeof createInMemoryApp>['app']; readonly path: string; readonly blob: Blob }

async function artIn(round: boolean): Promise<Art> {
  const { app } = createInMemoryApp({ files: {} });
  const path = round ? 'round.png' : 'square.png';
  const blob = await tokenArt(round);
  await app.vault.createBinary(path, await blob.arrayBuffer());
  await expect.poll(() => app.vault.getAbstractFileByPath(path)).toBeTruthy();
  return { app, path, blob };
}

const hero = ({ path }: Art, showRing: boolean): Character => ({ id: 'hero', kind: 'character', name: 'Bealsia', imagePath: path, x: 0, y: 0, showRing });
const heroEntry = ({ path }: Art): InitiativeEntry => ({ id: 'entry-hero', tokenId: 'hero', name: 'Bealsia', initiative: 14, initiativeModifier: 0, imagePath: path, isActive: false, isNPC: false, order: 0 });

/** The GM's tracker with the token's card, as a tile or a compact line; its art's `img`. */
function gmArt(art: Art, showRing: boolean, compact: boolean): HTMLImageElement {
  new SettingsService(art.app).set('initiativeCompact', compact);
  const store = createViewAtlasStore(art.app, `initiative-framed-${Math.random()}`);
  store.setState({
    persistenceEnabled: false,
    initiativeTrackerOpen: true,
    objects: { ...store.getState().objects, tokens: { hero: hero(art, showRing) } },
    initiative: { ...createDefaultInitiativeState(), entries: [heroEntry(art)] },
  });
  const ui = { app: art.app, view: null, pixiApp: null, renderer: null } as never;
  const { container } = render(React.createElement(AtlasUIContext.Provider, { value: ui }, React.createElement(ViewStoreProvider, { store }, React.createElement(InitiativeTracker))));
  return container.querySelector<HTMLImageElement>(compact ? '.atlas-initiative-card__backdrop img' : '.atlas-initiative-card__art img')!;
}

/** The players' list with the token's card; its art's `img`. */
function playersArt(art: Art, showRing: boolean): HTMLImageElement {
  const host = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  Object.assign(host.style, { position: 'relative', width: '420px', height: '600px' });
  const list = playersListOf({ entries: [heroEntry(art)], isActive: false, round: 1 }, { hero: hero(art, showRing) });
  renderPlayerInitiative(host, list, { showNames: false, mapShowsNameplates: true, portraitSrc: (src) => src, artViewBox: (imagePath, apply) => withArtViewBox(art.app, imagePath, apply) });
  return host.querySelector<HTMLImageElement>('.atlas-initiative-card__art img')!;
}

/**
 * How far the card zooms into the token's image, against the image filling the card whole: its `object-view-box`
 * (the art without its transparent margins) times the scale its `transform` adds.
 */
function artZoom(img: HTMLImageElement): number {
  const style = getComputedStyle(img);
  const scale = style.transform === 'none' ? 1 : new DOMMatrixReadOnly(style.transform).a;
  // Its computed value is as short as it can be written: `inset(14.58%)` is the same on every side
  const [top = 0, right = top, , left = right] = style.getPropertyValue('object-view-box').match(/[\d.]+/g)?.map(Number) ?? [];
  return scale / (1 - (left + right) / 100);
}

/** What the GM sees: the test vault's resource address loads nothing, so show the pixels themselves. */
async function shoot(img: HTMLImageElement, art: Art, name: string): Promise<void> {
  img.src = URL.createObjectURL(art.blob);
  await img.decode();
  await page.screenshot({ path: `${SHOTS}/${name}.png`, element: img.closest('.atlas-initiative-card')! });
}

describe('the art of a token without a ring on its initiative card', () => {
  const style = document.createElement('style');
  style.textContent = THEME + css;
  beforeEach(async () => {
    document.head.append(style);
    await page.viewport(1200, 900);
  });
  afterEach(() => {
    style.remove();
    document.body.innerHTML = '';
  });

  /** The square in a disc is 1/√2 of its width: the card shows that square, and zooms no closer. */
  const DISC_SQUARE = Math.SQRT2;

  it.each([false, true])('shows a round token as the square inside its disc, zoomed no closer (GM, compact view: %s)', async (compact) => {
    const art = await artIn(true);
    const img = gmArt(art, false, compact);
    await expect.poll(() => img.style.getPropertyValue('--atlas-art-view-box')).toMatch(/^inset\(/);
    expect(artZoom(img)).toBeCloseTo(DISC_SQUARE, 1);
    if (!compact) await shoot(img, art, 'gm-round');
  });

  it('shows a round token as the square inside its disc in the players\' list too', async () => {
    const art = await artIn(true);
    const img = playersArt(art, false);
    await expect.poll(() => img.style.getPropertyValue('--atlas-art-view-box')).toMatch(/^inset\(/);
    expect(artZoom(img)).toBeCloseTo(DISC_SQUARE, 1);
    await shoot(img, art, 'players-round');
  });

  it('still crops art that fills its image closer, so the frame it brings falls outside the card', async () => {
    const art = await artIn(false);
    const gm = gmArt(art, false, false);
    const players = playersArt(art, false);
    // Measured, with nothing to trim
    expect(await artInsetOf(art.app, art.path)).toBeNull();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(artZoom(gm)).toBeCloseTo(1.4, 2);
    expect(artZoom(players)).toBeCloseTo(1.4, 2);
  });

  it('shows a ringed round token as the same square', async () => {
    const art = await artIn(true);
    const img = gmArt(art, true, false);
    await expect.poll(() => img.style.getPropertyValue('--atlas-art-view-box')).toMatch(/^inset\(/);
    expect(artZoom(img)).toBeCloseTo(DISC_SQUARE, 1);
  });
});
