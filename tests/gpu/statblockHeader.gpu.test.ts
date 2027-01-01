import '../setup/obsidianDom';
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { setHeaderPartHidden } from '../../src/app/statblocks/model/templateHeader';
import type { HeaderPartId, StatblockTemplate, TemplateField } from '../../src/app/statblocks/model/templateTypes';
import { StatblockSheet } from '../../src/app/statblocks/render/StatblockSheet';
import type { StatblockTokenContext } from '../../src/app/statblocks/render/sheetTypes';
import { template } from '../unit/statblocks/template-editor/editorKit';
import { builtInRingPicture, IRON_RING_ID, shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { installLookSource } from '../../src/app/tokenLooks/lookSource';
import { resolveShownLook } from '../../src/app/tokenLooks/resolveLook';
import { statblockImageAt } from '../../src/app/services/statblockImageTarget';
import { THEME, frames, px } from './sidePanesHarness';

// Dice links reach the map view and the token link service, whose Node `events` has no browser build.
vi.mock('../../src/app/services/statblockDiceLinks', () => ({
  attachDiceRolling: () => () => undefined,
  diceLinkProps: () => ({}),
  linkDiceIn: () => undefined,
}));
vi.mock('../../src/app/statblocks/render/shared/useStatblockDiceRolling', () => ({ useStatblockDiceRolling: () => [undefined, null] }));

const TOLERANCE = 0.5;
const ART = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#5a7d4f"/></svg>')}`;
const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'image', label: 'Token art', type: 'image' },
  { key: 'level', label: 'Level', type: 'rating', meaning: 'rating' },
  { key: 'type', label: 'Type', type: 'text', meaning: 'creature-type' },
  { key: 'hp', label: 'Hit Points', type: 'number', meaning: 'hit-points' },
  { key: 'description', label: 'Description', type: 'markdown' },
  { key: 'ac', label: 'Armor Class', type: 'number' },
];
const VALUES = {
  name: 'Marsh Warden', image: ART, level: 3, type: 'Plant', hp: 45, ac: 14,
  description: 'The wardens grow where the old causeway sank, and they remember it.',
};
const TEMPLATE = template([{ id: 'statac01', type: 'stat', field: 'ac', look: 'run-in' }], FIELDS);
const h = React.createElement;

function hiding(...parts: HeaderPartId[]): StatblockTemplate {
  return parts.reduce((current, part) => setHeaderPartHidden(current, part, true), TEMPLATE);
}

/** `holder`: the class of the box the card stands in, a floating preview's. */
async function drawn(shown: StatblockTemplate, token?: StatblockTokenContext, holder = ''): Promise<HTMLElement> {
  const outer = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  outer.style.width = '480px';
  const host = (holder ? outer.createDiv({ cls: holder }) : outer).createDiv({ cls: 'atlas-fantasy-statblock' });
  render(h(StatblockSheet, { template: shown, name: 'Header', fields: VALUES, variant: 'full', token }), { container: host });
  await act(async () => { await frames(2); });
  return host.querySelector<HTMLElement>('.atlas-sb-header')!;
}

const part = (header: Element, id: string): DOMRect => header.querySelector(`[data-block-id="${id}"]`)!.getBoundingClientRect();

/**
 * The header every statblock has, with the real stylesheet: the token art at
 * the right across the header's height, at the left the name over the line
 * with the level and the type, then the hit points and the description, one
 * gap apart; a hidden part leaves no room behind.
 */
describe('the statblock header', () => {
  const style = document.createElement('style');
  style.textContent = THEME + css;
  beforeEach(async () => {
    await page.viewport(800, 600);
    document.head.append(style);
  });
  afterEach(() => {
    cleanup();
    style.remove();
    document.body.replaceChildren();
  });

  it('stands the token art at the right and the name, its line, the hit points and the description at the left, top to bottom', async () => {
    const header = await drawn(TEMPLATE);
    const box = header.getBoundingClientRect();
    const [name, level, type, hp, description, token] = ['header-name', 'header-level', 'header-type', 'header-hp', 'header-description', 'header-token']
      .map((id) => part(header, id));
    expect(Math.abs(token!.right - box.right)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(token!.top - box.top)).toBeLessThanOrEqual(TOLERANCE);
    for (const left of [name!, hp!, description!]) {
      expect(Math.abs(left.left - box.left)).toBeLessThanOrEqual(TOLERANCE);
      expect(left.right).toBeLessThanOrEqual(token!.left);
    }
    expect(Math.abs(name!.top - box.top)).toBeLessThanOrEqual(TOLERANCE);
    // The level and the type share the line under the name.
    expect(Math.abs(level!.top - type!.top)).toBeLessThanOrEqual(2);
    expect(type!.left).toBeGreaterThan(level!.right);
    expect(level!.top).toBeGreaterThanOrEqual(name!.bottom);
    expect(hp!.top).toBeGreaterThanOrEqual(level!.bottom);
    expect(description!.top).toBeGreaterThanOrEqual(hp!.bottom);
    // The blocks the template lays out stand below the whole header.
    const columns = header.nextElementSibling!.getBoundingClientRect();
    expect(columns.top).toBeGreaterThanOrEqual(Math.max(description!.bottom, token!.bottom));
  });

  it('leaves no gap where a hidden part would stand', async () => {
    const whole = await drawn(TEMPLATE);
    const gap = px(getComputedStyle(whole.querySelector('.atlas-sb-header__text')!).rowGap);
    const hpAfterLine = part(whole, 'header-hp').top - whole.querySelector('.atlas-sb-header__heading')!.getBoundingClientRect().bottom;
    expect(Math.abs(hpAfterLine - gap)).toBeLessThanOrEqual(TOLERANCE);
    cleanup();
    document.body.replaceChildren();

    const header = await drawn(hiding('level', 'type', 'description'));
    expect(header.querySelector('.atlas-sb-header__subtitle')).toBeNull();
    expect(header.querySelector('[data-block-id="header-description"]')).toBeNull();
    const name = part(header, 'header-name');
    const hp = part(header, 'header-hp');
    expect(Math.abs(hp.top - name.bottom - gap)).toBeLessThanOrEqual(TOLERANCE);
    const text = header.querySelector('.atlas-sb-header__text')!.getBoundingClientRect();
    expect(Math.abs(text.bottom - hp.bottom)).toBeLessThanOrEqual(TOLERANCE);
  });

  it.each(['atlas-statblock-preview-window', 'statblock-hover-preview', ''])('shows its token over the ground of what holds it (%s)', async (holder) => {
    const header = await drawn(TEMPLATE, undefined, holder);
    const portrait = header.querySelector<HTMLElement>('.atlas-sb-token-image')!;
    const { left, top, width, height } = portrait.getBoundingClientRect();
    const [over] = document.elementsFromPoint(left + width / 2, top + height / 2).filter((element) => portrait.contains(element) || getComputedStyle(element).backgroundColor !== 'rgba(0, 0, 0, 0)');
    expect(portrait.contains(over!), over?.className).toBe(true);
    // Behind the words, a press on it lands on the block that holds it: its menu is the picture's all the same.
    const pressed = document.elementFromPoint(left + width / 2, top + height / 2)!;
    expect(statblockImageAt(pressed), pressed.className).toBe(portrait.querySelector('img'));
    expect(statblockImageAt(header.querySelector('[data-block-id="header-name"]')!)).toBeNull();
  });

  it('shows a token as it stands on the map: its ring as wide as without art over it, that art reaching past it behind the words', async () => {
    const over = { over: { at: 0, width: 360 }, art: { picture: 'Art/whole.webp', scale: 3, x: 0, y: 0 } };
    const shown = { flat: resolveShownLook({}, { look: over }, IRON_RING_ID, shownBuiltInRing), deep: resolveShownLook({}, { look: { ...over, depth: true } }, IRON_RING_ID, shownBuiltInRing) };
    const stop = installLookSource({
      shownLook: ({ id }) => (id === 'deep' ? shown.deep : shown.flat),
      defaultRing: () => shownBuiltInRing(IRON_RING_ID),
      pictureUrl: (picture) => (picture.kind === 'built-in' ? builtInRingPicture(picture.ringId) : ART),
      onChange: () => () => undefined,
    });
    for (const depth of [false, true]) {
      const header = await drawn(TEMPLATE, { art: { src: ART, token: { id: depth ? 'deep' : 'flat', imagePath: 'Art/hag.webp' } } });
      const portrait = header.querySelector<HTMLElement>('.atlas-sb-token-image')!;
      const ring = portrait.querySelector('.atlas-token-ring')!.getBoundingClientRect();
      expect(ring.width).toBeCloseTo(72, 0);
      const layer = depth ? portrait.querySelector<HTMLElement>(':scope > .atlas-token-depth__stage')! : portrait;
      const reach = depth ? layer.getBoundingClientRect().width : px(getComputedStyle(portrait, '::after').width);
      expect(reach).toBeGreaterThan(72 * 2.5);
      // Were the art to take the pointer, the words over it would still be what is pressed.
      layer.style.pointerEvents = 'auto';
      const description = part(header, 'header-description');
      const hit = document.elementFromPoint(description.right - 4, description.top + 6)!;
      expect(portrait.contains(hit)).toBe(false);
      cleanup();
      document.body.replaceChildren();
    }
    stop();
  });
});
