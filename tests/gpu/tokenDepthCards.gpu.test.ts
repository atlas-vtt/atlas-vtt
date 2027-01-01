import '../setup/obsidianDom';
import { createElement, type CSSProperties } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { cdp, page } from 'vitest/browser';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import css from '../../styles/main.scss?inline';
import { TokenCreator } from '../../src/app/packages/components/asset-manager/TokenCreator';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { TokenPortrait } from '../../src/app/packages/components/shared/TokenPortrait';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { AdjustOver } from '../../src/app/ringPanel/AdjustOver';
import { AssetService } from '../../src/app/services/AssetService';
import { DEPTH_HEIGHTS, depthLean } from '../../src/app/tokenLooks/portraitDepth';
import type { PortraitLook } from '../../src/app/tokenLooks/portraitLayout';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import { ownRing, PLAIN_LOOK, picture, solidPicture } from '../helpers/lookFixtures';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const THEME = `:root { --background-primary: #e8e8ec; --background-secondary: #dedee3; --mono-0: #000000; --mono-100: #ffffff; --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; }`;
beforeAll(() => { document.head.appendChild(document.createElement('style')).textContent = THEME + css; });
afterEach(cleanup);

type Rgb = readonly [number, number, number];
const one = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
const frames = (count = 3): Promise<void> => new Promise((resolve) => {
  let left = count;
  const step = (): void => { if (--left <= 0) resolve(); else requestAnimationFrame(step); };
  requestAnimationFrame(step);
});

const ringPicture = (): string => picture(256, 256, (context) => {
  context.strokeStyle = '#ff0000';
  context.lineWidth = 38;
  context.beginPath();
  context.arc(128, 128, 109, 0, Math.PI * 2);
  context.stroke();
});

/** Bright green bar crossing the ring horizontally from edge to edge, clear above and below. */
const barPicture = (): string => picture(256, 256, (context) => {
  context.fillStyle = '#00ff00';
  context.fillRect(0, 96, 256, 64);
});

async function pixelsOf(element: HTMLElement): Promise<{ width: number; height: number; at: (x: number, y: number) => Rgb }> {
  const shot = await page.elementLocator(element).screenshot({ save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${shot}`;
  await image.decode();
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  return {
    width: image.width,
    height: image.height,
    at: (x, y) => {
      const o = (Math.round(y) * image.width + Math.round(x)) * 4;
      return [data[o]!, data[o + 1]!, data[o + 2]!];
    },
  };
}

const luma = ([r, g, b]: Rgb): number => 0.299 * r + 0.587 * g + 0.114 * b;
const isGreen = ([r, g, b]: Rgb): boolean => g > 140 && g > r + 70 && g > b + 70;
const isRed = ([r, g, b]: Rgb): boolean => r > 120 && r > g + 60 && r > b + 60;

/** Opens Edit token with a crisp test ring (built-in oak) and solid art, with depth unless told otherwise. */
async function openDeepEditToken(depth = true): Promise<void> {
  const { app } = createInMemoryApp();
  AssetService.resetInstance();
  await AssetService.getInstance(app).initialize();
  const url = barPicture();
  const token = {
    id: 'deep-token', name: 'Deep Token', imageUrl: url, imagePath: 'bar.png', tags: [], showRing: true, wholeArtUrl: url,
    look: { ring: 'atlas:oak', background: { colour: '#f2ece0' }, art: { picture: 'bar.png', scale: 1.4, x: 0, y: 0 }, over: { at: 90, width: 120 }, depth },
  };
  render(createElement(
    AtlasUIContext.Provider,
    { value: { app, view: null, pixiApp: null, renderer: null } },
    createElement(TooltipProvider, null, createElement('div', { className: 'atlas-vtt-plugin' }, createElement(TokenCreator, { isOpen: true, mode: 'token', onClose: () => undefined, editTokens: [token] }))),
  ));
  await expect.poll(() => document.querySelector(depth ? '.atlas-token-card__look.atlas-token-portrait--depth' : '.atlas-token-card__look')).not.toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 350));
}

/** Bright green vertical bar rising above the ring, clear left and right. */
const spirePicture = (): string => picture(256, 256, (context) => {
  context.fillStyle = '#00ff00';
  context.fillRect(108, 0, 40, 140);
});

async function mouse(type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', x: number, y: number, button: 'none' | 'left' = 'none', buttons = 0): Promise<void> {
  const host = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  const px = host.left + (x * host.width) / window.innerWidth;
  const py = host.top + (y * host.height) / window.innerHeight;
  await cdp().send('Input.dispatchMouseEvent', { type, x: px, y: py, button, buttons, clickCount: type === 'mousePressed' ? 1 : 0 });
}

describe('token depth on cards and overflow stages', () => {
  it('shows quiet still depth at rest (rim shade from top-left, contact shadow on and beside ring) while keeping non-depth portraits flat', async () => {
    await page.viewport(900, 600);
    const ringUrl = ringPicture();
    const spireUrl = spirePicture();
    const shown: ShownLook = {
      ...PLAIN_LOOK,
      ring: ownRing('ring.png', { opening: { x: 0, y: 0, radius: 0.72 } }),
      background: { kind: 'colour', colour: '#f4efe6' },
      art: { picture: { kind: 'vault', path: 'spire.png' }, scale: 1.5, x: 0, y: 0 },
      over: { kind: 'arc', arc: { at: 0, width: 120 } },
      depth: true,
    };
    const look: PortraitLook = { shown, pictureUrl: (ref) => (ref.kind === 'vault' && ref.path === 'ring.png' ? ringUrl : spireUrl) };
    const stageStyle: CSSProperties = { position: 'relative', width: 260, height: 260, background: '#dcdce0', display: 'inline-block', margin: 12 };
    const slotStyle: CSSProperties = { position: 'absolute', inset: '21%' };
    render(createElement(
      'div', { className: 'atlas-vtt-plugin' },
      createElement('div', { id: 'deep-stage', style: stageStyle }, createElement('div', { style: slotStyle }, createElement(TokenPortrait, { src: spireUrl, look, alt: '', fit: 'token', depth: true, style: { width: '100%', height: '100%' } }))),
      createElement('div', { id: 'flat-stage', style: stageStyle }, createElement('div', { style: slotStyle }, createElement(TokenPortrait, { src: spireUrl, look, alt: '', fit: 'token', style: { width: '100%', height: '100%' } }))),
    ));
    await frames(6);

    const deep = await pixelsOf(one('#deep-stage'));
    const flat = await pixelsOf(one('#flat-stage'));
    const mid = deep.width / 2;
    const tokenR = (deep.width * 0.58) / 2;

    // Top-left inner opening is softly shaded compared to bottom-right opening on the uniform background.
    const topLeftOpen = deep.at(mid - tokenR * 0.45, mid - tokenR * 0.45);
    const bottomRightOpen = deep.at(mid + tokenR * 0.45, mid + tokenR * 0.45);
    expect(luma(topLeftOpen)).toBeLessThan(luma(bottomRightOpen) - 10);
    // Lit area of the background keeps its true colour (matches flat within a few levels).
    expect(Math.abs(luma(bottomRightOpen) - luma(flat.at(mid + tokenR * 0.45, mid + tokenR * 0.45)))).toBeLessThan(6);

    // Without the `depth` prop, the same `depth: true` look stays completely flat (no rim shade).
    expect(Math.abs(luma(flat.at(mid - tokenR * 0.45, mid - tokenR * 0.45)) - luma(flat.at(mid + tokenR * 0.45, mid + tokenR * 0.45)))).toBeLessThan(3);

    // Overflowing spire casts a contact shadow down-right on the top of the ring (right of spire darker than left).
    const ringRightOfSpire = deep.at(mid + tokenR * 0.28, mid - tokenR * 0.85);
    const ringLeftOfSpire = deep.at(mid - tokenR * 0.28, mid - tokenR * 0.85);
    expect(luma(ringRightOfSpire)).toBeLessThan(luma(ringLeftOfSpire) - 6);

    // Far shadow beside the ring falls down-right of the spire and ring on the card surface.
    const besideRightOfSpire = deep.at(mid + tokenR * 0.34, mid - tokenR * 1.18);
    const besideLeftOfSpire = deep.at(mid - tokenR * 0.34, mid - tokenR * 1.18);
    expect(luma(besideRightOfSpire)).toBeLessThan(luma(besideLeftOfSpire) - 6);
  });

  it('has no seam across the ring where art overflows, at rest and at full lean in all directions', async () => {
    await page.viewport(900, 600);
    const ringUrl = ringPicture();
    const barUrl = barPicture();
    const shown: ShownLook = {
      ...PLAIN_LOOK,
      ring: ownRing('ring.png', { opening: { x: 0, y: 0, radius: 0.72 } }),
      background: { kind: 'colour', colour: '#0000ff' },
      art: { picture: { kind: 'vault', path: 'bar.png' }, scale: 1.4, x: 0, y: 0 },
      over: { kind: 'arc', arc: { at: 90, width: 120 } },
      depth: true,
    };
    const look: PortraitLook = { shown, pictureUrl: (ref) => (ref.kind === 'vault' && ref.path === 'ring.png' ? ringUrl : barUrl) };
    const edge = depthLean(1, 0).x;
    const cases: readonly [string, number, number][] = [['rest', 0, 0], ['lean-right', edge, 0], ['lean-left', -edge, 0], ['lean-up', 0, -edge], ['lean-down', 0, edge]];
    for (const [label, lx, ly] of cases) {
      cleanup();
      const portraitStyle: CSSProperties = { width: '100%', height: '100%' };
      Object.assign(portraitStyle, { '--atlas-depth-x': String(lx), '--atlas-depth-y': String(ly), '--atlas-depth-mag': String(Math.hypot(lx, ly) > 0 ? 1 : 0) });
      render(createElement(
        'div', { className: 'atlas-vtt-plugin' },
        createElement('div', { id: 'seam-stage', style: { position: 'relative', width: 260, height: 260, background: '#ffffff' } },
          createElement('div', { style: { position: 'absolute', inset: '21%' } }, createElement(TokenPortrait, { src: barUrl, look, alt: '', fit: 'token', depth: true, style: portraitStyle }))),
      ));
      await frames(5);
      const snap = await pixelsOf(one('#seam-stage'));
      const mid = snap.width / 2;
      const tokenR = (snap.width * 0.58) / 2;
      const barY = mid + ly * DEPTH_HEIGHTS.over * tokenR;
      // Left side (outside the 90° overflow slice) stays cut by the red ring.
      expect(isRed(snap.at(mid - tokenR * 0.86, mid)), `${label}: left ring`).toBe(true);
      // Right side (inside the overflow slice): continuous green from inside opening past outer ring edge, zero red seam!
      for (let frac = 0.2; frac <= 1.05; frac += 0.04) {
        const px = snap.at(mid + tokenR * frac, barY);
        expect(isGreen(px), `${label}: pixel at r=${frac.toFixed(2)} was rgb(${px.join(',')})`).toBe(true);
        expect(isRed(px), `${label}: red ring leaked at r=${frac.toFixed(2)}`).toBe(false);
      }
    }
  });

  it('leans art and background in opposite directions with the mouse on a card, keeps the ring fixed, settles on leave, and freezes while handles are out or dragging', async () => {
    await page.viewport(1400, 900);
    await openDeepEditToken();
    const well = one('.atlas-token-card__art');
    const portrait = one('.atlas-token-card__look');
    const ring = one('.atlas-token-ring');
    const back = one('.atlas-token-depth__back-paint');
    const overArt = one('.atlas-token-depth__ring + .atlas-token-depth__stage .atlas-token-depth__art');
    const wellBox = well.getBoundingClientRect();
    const portraitBox = portrait.getBoundingClientRect();

    const ringRest = ring.getBoundingClientRect();
    const backRest = back.getBoundingClientRect();
    const overRest = overArt.getBoundingClientRect();

    // Move pointer to the right edge of the art well: art leans right, background shifts left, ring stays fixed.
    await mouse('mouseMoved', wellBox.right - 2, wellBox.top + wellBox.height / 2);
    await frames(4);
    const expectedArtShift = depthLean(1, 0).x * DEPTH_HEIGHTS.over * (portraitBox.width / 2);
    const ringLean = ring.getBoundingClientRect();
    const backLean = back.getBoundingClientRect();
    const overLean = overArt.getBoundingClientRect();
    const innerArtMatrix = new DOMMatrixReadOnly(getComputedStyle(one('.atlas-token-image-wrapper'), '::before').transform);
    const overArtMatrix = new DOMMatrixReadOnly(getComputedStyle(overArt).transform);

    expect(Math.abs(ringLean.left - ringRest.left)).toBeLessThan(0.5);
    expect(overLean.left - overRest.left).toBeGreaterThan(expectedArtShift * 0.8);
    expect(Math.abs(innerArtMatrix.m41 - overArtMatrix.m41)).toBeLessThan(0.2);
    expect(backLean.left + backLean.width / 2).toBeLessThan(backRest.left + backRest.width / 2 - 4);

    // Leaving the card starts settling back to 0.
    await mouse('mouseMoved', wellBox.right + 120, wellBox.top);
    expect(portrait.classList.contains('atlas-token-portrait--depth-settling')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 320));
    expect(Math.abs(overArt.getBoundingClientRect().left - overRest.left)).toBeLessThan(0.5);

    // Opening overflow handles prevents any lean while handles are out (and while the eraser is active).
    await mouse('mouseMoved', wellBox.right - 2, wellBox.top + wellBox.height / 2);
    await frames(4);
    expect(Number(portrait.style.getPropertyValue('--atlas-depth-x'))).toBeGreaterThan(0.3);
    act(() => { one('.atlas-token-card__arc').click(); });
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(document.querySelectorAll('.atlas-over-arc__handle')).toHaveLength(3);
    expect(portrait.style.getPropertyValue('--atlas-depth-x')).toBe('0');
    const grownWell = well.getBoundingClientRect();
    await mouse('mouseMoved', grownWell.right - 2, grownWell.top + grownWell.height / 2);
    await frames(4);
    expect(portrait.style.getPropertyValue('--atlas-depth-x')).toBe('0');

    // Close handles, lean again, then verify dragging the art snaps lean to 0 and keeps it there during the drag.
    act(() => { one('.atlas-token-card__arc').click(); });
    await new Promise((resolve) => setTimeout(resolve, 350));
    const settledWell = well.getBoundingClientRect();
    const dragX = settledWell.right - 4;
    const dragY = settledWell.top + settledWell.height / 2;
    await mouse('mouseMoved', dragX, dragY);
    await frames(4);
    expect(Number(portrait.style.getPropertyValue('--atlas-depth-x'))).toBeGreaterThan(0.3);
    await mouse('mousePressed', dragX, dragY, 'left', 1);
    expect(portrait.style.getPropertyValue('--atlas-depth-x')).toBe('0');
    await mouse('mouseMoved', settledWell.left + 20, dragY, 'left', 1);
    await frames(4);
    expect(portrait.style.getPropertyValue('--atlas-depth-x')).toBe('0');
    await mouse('mouseReleased', settledWell.left + 20, dragY, 'left', 0);
  });

  it('does nothing at all on a flat card', async () => {
    await page.viewport(1400, 900);
    await openDeepEditToken(false);
    const box = one('.atlas-token-card__art').getBoundingClientRect();
    await mouse('mouseMoved', box.right - 2, box.top + box.height / 2);
    await frames(4);
    expect(one('.atlas-token-card__look').getAttribute('style')).not.toContain('--atlas-depth');
  });

  it('keeps a narrow opening filled with its background at full lean', async () => {
    const ringUrl = picture(256, 256, (context) => {
      context.strokeStyle = '#ff0000';
      context.lineWidth = 90;
      context.beginPath();
      context.arc(128, 128, 83, 0, Math.PI * 2);
      context.stroke();
    });
    const shown: ShownLook = { ...PLAIN_LOOK, ring: ownRing('ring.png', { opening: { x: 0, y: 0, radius: 0.3 } }), background: { kind: 'colour', colour: '#0000ff' }, depth: true };
    const lean = depthLean(1, 0).x;
    const style = { width: '100%', height: '100%', '--atlas-depth-x': String(lean), '--atlas-depth-mag': '1' } as CSSProperties;
    render(createElement('div', { id: 'narrow', style: { width: 400, height: 400, background: '#ffffff' } }, createElement(TokenPortrait, { src: null, look: { shown, pictureUrl: () => ringUrl }, alt: '', fit: 'token', depth: true, style })));
    await frames(5);
    const snap = await pixelsOf(one('#narrow'));
    for (let share = -0.295; share <= 0.295; share += 0.005) expect(snap.at(200 + share * 200, 200)[0], `beside the background at ${share.toFixed(3)}`).toBeLessThan(120);
  });

  it('shows still depth on AdjustOver without leaning under the pointer', async () => {
    await page.viewport(800, 700);
    const pic = solidPicture('#2040ff', 64, 64);
    const look: PortraitLook = {
      shown: { ...PLAIN_LOOK, art: { picture: { kind: 'vault', path: 'art.png' }, scale: 1.5, x: 0, y: 0 }, over: { kind: 'arc', arc: { at: 0, width: 180 } }, depth: true },
      pictureUrl: () => pic,
    };
    render(createElement('div', { className: 'atlas-vtt-plugin', style: { width: 400 } }, createElement(AdjustOver, { art: null, arc: { at: 0, width: 180 }, look, onDone: () => undefined })));
    await frames(4);
    const portrait = one('.atlas-adjust-over__token .atlas-token-portrait');
    expect(portrait.classList.contains('atlas-token-portrait--depth')).toBe(true);
    const stage = one('.atlas-adjust-over__stage');
    const box = stage.getBoundingClientRect();
    await mouse('mouseMoved', box.right - 4, box.top + box.height / 2);
    await frames(4);
    expect(portrait.style.getPropertyValue('--atlas-depth-x')).toBe('');
  });
});
