import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { MUSIC_COLLECTIONS } from '@/app/soundLibrary/musicPacks';
import { libraryRig, type LibraryRig } from '../helpers/libraryRig';
import { ATLAS_DARK, settled, stageFrame } from './sound/libraryScene';
import { centreOf, mouse } from './realMouse';

/** A sound library's rows light whole under the pointer and while pressed: the rail's roots and tags, and the starter music panel's rows. */

const VINDSVEPT = MUSIC_COLLECTIONS.find((each) => each.id === 'vindsvept')!;
const BUCKLEY = MUSIC_COLLECTIONS.find((each) => each.id === 'scott-buckley')!;

function only<T extends Element>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`No ${selector}`);
  return found;
}

/** What the theme's hover fill computes to, read from an element given it. */
function fillOf(variable: string): string {
  const probe = only<HTMLElement>('.lib-frame').createDiv();
  probe.style.background = `var(${variable})`;
  const fill = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return fill;
}

const pressTint = (element: Element): boolean => getComputedStyle(element).backgroundImage.includes('gradient');

describe('a row of the sound library', () => {
  let rig: LibraryRig | null = null;
  let frame: ReturnType<typeof stageFrame> | null = null;

  beforeEach(async () => {
    await page.viewport(1280, 800);
    rig = await libraryRig({ local: { music: '/m', ambience: '/a' } });
    for (let index = 1; index <= 3; index++) rig.locations.music.addFile(`Battle/Track ${index}.ogg`);
    // Every Vindsvept pack is there, so its head's get is spent; Scott Buckley's are not.
    for (const pack of VINDSVEPT.packs) {
      for (let index = 1; index <= pack.tracks; index++) rig.locations.music.addFile(`${VINDSVEPT.folder}/${pack.name}/Instrumental/Track ${index}.opus`);
    }
    frame = stageFrame(ATLAS_DARK, 1280, 800);
    // Obsidian's, which the theme of the library's shots leaves out: the press tint and the pressed fill read them.
    // On the body, as the panel is portalled out of the frame.
    document.body.style.setProperty('--mono-rgb-100', '240, 230, 208');
    document.body.style.setProperty('--background-modifier-active-hover', 'rgba(240, 230, 208, 0.14)');
    rig.mount(frame.host);
    rig.library.rescan(Date.now() + 100_000);
    await expect.poll(() => document.querySelectorAll('.atlas-sound-lib__tag').length).toBeGreaterThan(0);
    await settled();
  });

  afterEach(async () => {
    await mouse.hover(0, 0);
    rig?.unmount();
    rig = null;
    frame?.remove();
    frame = null;
    document.body.style.removeProperty('--mono-rgb-100');
    document.body.style.removeProperty('--background-modifier-active-hover');
  });

  it('lights a root in the rail whole, over its count and ⋯, and presses it whole', async () => {
    const root = [...document.querySelectorAll('.atlas-sound-lib__root')].find((one) => !one.classList.contains('atlas-sound-lib__root--selected'))!;
    const count = only('small', root);
    await mouse.hover(centreOf(count).x, centreOf(count).y);
    await expect.poll(() => getComputedStyle(root).backgroundColor).toBe(fillOf('--background-modifier-hover'));
    const more = only('.atlas-sound-lib__more', root);
    await mouse.hover(centreOf(more).x, centreOf(more).y);
    expect(getComputedStyle(root).backgroundColor).toBe(fillOf('--background-modifier-hover'));

    // Past the ⋯, at the row's end, only the name's stretch over the row takes the press.
    const end = { x: root.getBoundingClientRect().right - 2, y: centreOf(root).y };
    expect(end.x).toBeGreaterThan(more.getBoundingClientRect().right);
    expect(document.elementFromPoint(end.x, end.y)?.closest('button')?.className).toContain('atlas-sound-lib__root-name');
    await mouse.down(end.x, end.y);
    expect(pressTint(root)).toBe(true);
    expect(pressTint(only('.atlas-sound-lib__root-name', root))).toBe(false);
    await mouse.up(end.x, end.y);
    await settled();
    expect(root.classList.contains('atlas-sound-lib__root--selected')).toBe(true);
  });

  it('keeps a tag lit while the pointer is on its ⋯', async () => {
    const line = only('.atlas-sound-lib__tag-line');
    const more = only('.atlas-sound-lib__more', line);
    await mouse.hover(centreOf(more).x, centreOf(more).y);
    await expect.poll(() => getComputedStyle(line).backgroundColor).toBe(fillOf('--background-modifier-hover'));
  });

  describe('in the starter music panel', () => {
    beforeEach(async () => {
      const offer = [...document.querySelectorAll<HTMLButtonElement>('.atlas-sound-lib__starter')].find((button) => button.textContent?.includes('music'))!;
      await act(async () => offer.click());
      await expect.poll(() => document.querySelector('.atlas-sound-packs')?.getAttribute('data-side') ?? null).not.toBeNull();
      await settled();
    });

    // The panel is cut to the room above its offer, so a head further down is scrolled to first, as a GM would.
    const head = (name: string): HTMLElement => {
      const found = only<HTMLElement>(`.atlas-sound-packs__section[aria-label="${name}"] .atlas-sound-packs__head`);
      found.scrollIntoView({ block: 'nearest' });
      return found;
    };
    const folded = (name: string): boolean => only(`[aria-label="${name}"] .atlas-sound-packs__toggle`).getAttribute('aria-expanded') === 'false';

    it('stands at its offer without covering it, no taller than the room on its side, its sections scrolling', async () => {
      const offer = only<HTMLButtonElement>('.atlas-sound-lib__starter[aria-expanded="true"]');
      for (const height of [800, 700]) {
        await page.viewport(1280, height);
        await settled();
        const box = only('.atlas-sound-packs').getBoundingClientRect();
        const at = offer.getBoundingClientRect();
        expect(box.bottom <= at.top || box.top >= at.bottom).toBe(true);
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(box.bottom).toBeLessThanOrEqual(height);
        expect(document.elementFromPoint(centreOf(offer).x, centreOf(offer).y)?.closest('button')).toBe(offer);
        const sections = only('.atlas-sound-packs__sections');
        expect(sections.scrollHeight).toBeGreaterThan(sections.clientHeight);
      }
    });

    it('lights a composer\'s head whole, its size and get included, and presses it whole between its name and its size', async () => {
      const buckley = head(BUCKLEY.credit.name);
      const size = only('.atlas-sound-packs__get .atlas-sound-packs__detail', buckley);
      await mouse.hover(centreOf(size).x, centreOf(size).y);
      await expect.poll(() => getComputedStyle(buckley).backgroundColor).toBe(fillOf('--background-modifier-hover'));
      const panel = only('.atlas-sound-packs__sections').getBoundingClientRect();
      const rect = buckley.getBoundingClientRect();
      expect(panel.right - rect.right).toBeLessThan(2);
      expect(rect.left - panel.left).toBeLessThan(2);

      // Between the fold and the get, where only the fold's stretch over the head lies.
      const toggleRect = only('.atlas-sound-packs__toggle', buckley).getBoundingClientRect();
      const getRect = only('.atlas-sound-packs__get', buckley).getBoundingClientRect();
      expect(getRect.left - toggleRect.right).toBeGreaterThanOrEqual(2);
      const gap = { x: (toggleRect.right + getRect.left) / 2, y: centreOf(buckley).y };
      expect(document.elementFromPoint(gap.x, gap.y)?.closest('button')?.className).toContain('atlas-sound-packs__toggle');
      await mouse.hover(gap.x, gap.y);
      await mouse.down(gap.x, gap.y);
      expect(pressTint(buckley)).toBe(true);
      expect(getComputedStyle(buckley).backgroundColor).toBe(fillOf('--background-modifier-active-hover'));
      await mouse.up(gap.x, gap.y);
      await settled();
      expect(folded(BUCKLEY.credit.name)).toBe(true);
    });

    it('presses the get alone, and folds a head whose collection is all there from its tick and size', async () => {
      const buckleyGet = only('.atlas-sound-packs__get', head(BUCKLEY.credit.name));
      expect(document.elementFromPoint(centreOf(buckleyGet).x, centreOf(buckleyGet).y)?.closest('button')).toBe(buckleyGet);

      const vindsvept = head(VINDSVEPT.credit.name);
      const spent = only<HTMLButtonElement>('.atlas-sound-packs__get', vindsvept);
      expect(spent.disabled).toBe(true);
      const { x, y } = centreOf(spent);
      await mouse.hover(x, y);
      await mouse.click(x, y);
      await settled();
      expect(folded(VINDSVEPT.credit.name)).toBe(true);
    });
  });
});
