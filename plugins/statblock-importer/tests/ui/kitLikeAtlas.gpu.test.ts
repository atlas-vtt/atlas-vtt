import { clearStage, force, LOOK, pixelDiff, sideBySide, styleDiff, VIEWPORT, type ForcedState, type Sides, type Theme } from '../support/kitStage';
import React from 'react';
import { RotateCcw } from 'lucide-react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { Dialog } from '../../src/ui/common/Dialog';
import { Button, CloseButton, SegmentedControl, SliderRow, ToggleSwitch } from '../../src/ui/common/primitives';
import { PanelProvider, type Panel } from '../../src/ui/panel/PanelContext';
import { BookCheatSheet } from '../../src/ui/read/BookCheatSheet';
import { bookCheatSheetSections } from '../../src/ui/read/bookKeys';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { t } from '../../src/i18n';
import { atlasButton, atlasCheatSheet, atlasClose, atlasConfirm, atlasNotice, atlasSegmented, atlasSliderRow, atlasTabs, atlasToggle, type AtlasVariant, type DialogText } from '../support/atlasParts';
import { HOST_CLASSES, NOTICE_CLASSES } from '../../src/ui/notice/notices';

/**
 * The kit's parts beside Atlas's, drawn by the rules Atlas builds: in both themes, at rest and in every state they take,
 * each part computes the same look as Atlas's and lays the same pixels on screen.
 */

const h = React.createElement;
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const noop = (): void => undefined;

beforeAll(async () => {
  await page.viewport(VIEWPORT.width, VIEWPORT.height);
});
afterEach(clearStage);

/** A part's text colour, and the borders that take it where they are drawn none. */
const TEXT_COLOUR: readonly string[] = ['color', 'border-top-color', 'border-left-color'];

/** What differs between each pair of elements, in each state named, in `look`; pixels too, unless told not to. */
/** Holds a list of differences to be empty, naming each in the failure. */
function expectNone(found: readonly string[]): void {
  expect(found, `\n${found.join('\n')}\n`).toEqual([]);
}

async function differences(sides: Sides, pairs: readonly (readonly [string, string])[], states: readonly (ForcedState | null)[], { look = LOOK, pixels = true }: { readonly look?: readonly string[]; readonly pixels?: boolean } = {}): Promise<string[]> {
  const found: string[] = [];
  for (const [atlasSelector, importerSelector] of pairs) {
    const atlas = sides.atlas.querySelector(atlasSelector);
    const importer = sides.importer.querySelector(importerSelector);
    if (!atlas || !importer) {
      found.push(`${atlasSelector}: ${atlas ? 'found' : 'missing'} | ${importer ? 'found' : 'missing'}`);
      continue;
    }
    for (const state of states) {
      force(atlas, state);
      force(importer, state);
      // Both sides ease into a state alike; the comparison is of where they come to rest.
      await wait(state ? 420 : 0);
      const label = `${atlasSelector} ${state ?? 'rest'}`;
      found.push(...styleDiff(atlas, importer, look).map((each) => `${label} ${each}`));
      const off = pixels ? await pixelDiff(atlas, importer) : null;
      if (off) found.push(`${label} ${off}`);
    }
    force(atlas, null);
    force(importer, null);
  }
  return found;
}

const DIALOG: DialogText = { title: 'Undo import?', icon: RotateCcw, message: '4 tokens leave Atlas\'s library.', cancel: 'Cancel', confirm: 'Undo import' };

describe.each<Theme>(['dark', 'light'])('the kit beside Atlas, %s', (theme) => {
  it('draws every button as Atlas does, at rest, under the pointer, pressed and disabled', async () => {
    const rows: readonly [AtlasVariant, 'default' | 'sm' | 'icon', string, boolean][] = [
      ['outline', 'sm', 'Cancel', false], ['default', 'sm', 'Import', false], ['destructive', 'sm', 'Undo import', false],
      ['secondary', 'sm', 'Keep both', false], ['default', 'default', 'Back', false], ['default', 'sm', 'Import', true], ['ghost', 'sm', 'More', false],
    ];
    const cell = (node: React.ReactNode, at: number): React.ReactElement => h('div', { key: at, style: { position: 'absolute', left: 8, top: 8 + at * 48 } }, node);
    const sides = await sideBySide(theme, 200, 360,
      rows.map(([variant, size, label, disabled], at) => cell(atlasButton(variant, size, label, disabled), at)),
      rows.map(([variant, size, label, disabled], at) => cell(h(Button, { type: 'button', variant, size, disabled }, label), at)));
    const pairs = rows.map((_, at) => [`div:nth-child(${at + 1}) > button`, `div:nth-child(${at + 1}) > button`] as const);
    expectNone(await differences(sides, pairs, [null, 'hover', 'active', 'focus']));
  });

  it('draws the close button as Atlas does, in a panel\'s corner and alone', async () => {
    const sides = await sideBySide(theme, 80, 60, atlasClose(), h(CloseButton, { onClick: noop }));
    expectNone(await differences(sides, [['button', 'button']], [null, 'hover', 'active']));
    const button = sides.importer.querySelector('button');
    if (!button) throw new Error('no close button');
    force(button, 'focus');
    const focused = getComputedStyle(button);
    expect([focused.boxShadow, focused.outlineStyle], 'the close button shows no focus ring, where Atlas\'s does').toEqual(['none', 'none']);
    expect(sides.importer.querySelector('button')?.getAttribute('aria-label'), 'the close button names its action').toBe('Close');
  });

  it('draws the segmented control as Atlas does, its chosen option in no accent, the others muted as Atlas\'s tabs', async () => {
    const labels = ['All ticked', 'With art', 'Tokens'] as const;
    const segmented = (): React.ReactElement => h(SegmentedControl<string>, { ariaLabel: 'Scope', value: 'With art', onChange: noop, options: labels.map((label) => ({ value: label, label })) });
    const sides = await sideBySide(theme, 360, 60, atlasSegmented(labels, 1), segmented());
    const option = (at: number): readonly [string, string] => [`button:nth-of-type(${at})`, `button:nth-of-type(${at})`];
    // Atlas's own segmented control draws its unchosen options bright, which the track's pixels hold.
    expectNone(await differences(sides, [['.atlas-segmented', '.asi-segmented']], [null], { pixels: false }));
    expectNone(await differences(sides, [option(2)], [null]));
    expectNone(await differences(sides, [option(1), option(3)], [null, 'hover', 'active'], { look: LOOK.filter((property) => !TEXT_COLOUR.includes(property)), pixels: false }));
    clearStage();
    const tabs = await sideBySide(theme, 360, 60, atlasTabs(labels, 1), segmented());
    expectNone(await differences(tabs, [option(1), option(2), option(3)], [null, 'hover'], { look: ['color'], pixels: false }));
  });

  it('draws the switch as Atlas does, on and off, at each size, at rest and under the pointer', async () => {
    const sizes = ['m', 's', 'xs'] as const;
    const cells = (draw: (on: boolean, size: (typeof sizes)[number]) => React.ReactNode): React.ReactNode[] =>
      sizes.flatMap((size, row) => [true, false].map((on, column) => h('div', { key: `${size}${on}`, className: 'cell', style: { position: 'absolute', left: 8 + column * 80, top: 8 + row * 56 } }, draw(on, size))));
    const sides = await sideBySide(theme, 180, 180, cells(atlasToggle), cells((on, size) => h(ToggleSwitch, { value: on, size, onChange: noop })));
    const pairs = sizes.flatMap((_, row) => [1, 2].map((column) => {
      const at = `.cell:nth-child(${row * 2 + column}) > [role=switch]`;
      return [at, at] as const;
    }));
    expectNone(await differences(sides, pairs, [null, 'hover', 'focus']));
    const parts = pairs.flatMap(([at]) => ['__switch', '__thumb'].map((part) => [`${at} .atlas-toggle${part}`, `${at} .asi-toggle${part}`] as const));
    expectNone(await differences(sides, parts, [null]));
  });

  it('draws a slider row as Atlas\'s menus do, its thumb on the track\'s centre line at the value', async () => {
    const values = [0, 10, 25] as const;
    const cell = (node: React.ReactNode, at: number): React.ReactElement => h('div', { key: at, className: 'cell', style: { position: 'absolute', left: 8, top: 8 + at * 64, width: 220 } }, node);
    const sides = await sideBySide(theme, 240, 200,
      values.map((value, at) => cell(atlasSliderRow('Sides', value, 25, `${value}%`), at)),
      values.map((value, at) => cell(h(SliderRow, { label: 'Sides', value, min: 0, max: 25, format: (shown: number) => `${shown}%`, onChange: noop }), at)));
    const parts = values.flatMap((_, at) => {
      const cell = `.cell:nth-child(${at + 1})`;
      return [
        [`${cell} .atlas-dropdown-label`, `${cell} .asi-slider-row__label`],
        [`${cell} .atlas-dropdown-slider-row__value`, `${cell} .asi-slider-row__value`],
        [`${cell} .slider-root`, `${cell} .asi-slider`],
        [`${cell} .slider-track`, `${cell} .asi-slider__track`],
        [`${cell} .slider-range`, `${cell} .asi-slider__range`],
      ] as const;
    });
    expectNone(await differences(sides, parts, [null]));
    const thumbs = values.map((_, at) => [`.cell:nth-child(${at + 1}) .slider-thumb`, `.cell:nth-child(${at + 1}) .asi-slider__thumb`] as const);
    expectNone(await differences(sides, thumbs, [null, 'hover', 'focus']));
    for (const [, thumb] of thumbs) {
      const track = sides.importer.querySelector(thumb)!.closest('.asi-slider')!.querySelector('.asi-slider__track')!.getBoundingClientRect();
      const disc = sides.importer.querySelector(thumb)!.getBoundingClientRect();
      expect(Math.abs((disc.top + disc.bottom) / 2 - (track.top + track.bottom) / 2)).toBeLessThan(0.5);
    }
  });

  it('draws a notice as Atlas draws its notice card, placed in Obsidian\'s stack as Atlas places it', async () => {
    const message = 'The PDF could not be added: it is not a PDF.';
    const importer = h('div', { className: ['notice-container', ...HOST_CLASSES].join(' ') }, h('div', { className: ['notice', ...NOTICE_CLASSES].join(' '), role: 'status' }, message));
    const sides = await sideBySide(theme, 420, 120, atlasNotice(message), importer);
    // In a box of its own each, not fixed to the page's corner, so the two stand apart to be compared.
    for (const side of [sides.atlas, sides.importer]) (side.querySelector('.notice-container') as HTMLElement).style.position = 'absolute';
    await page.screenshot({ path: `__screenshots__/notice-beside-atlas-${theme}.png` });
    expectNone(await differences(sides, [['.notice', '.notice']], [null]));
    expectNone(await differences(sides, [['.notice-container', '.notice-container']], [null], { look: ['top', 'padding-top', 'padding-right', 'overflow-x', 'z-index'], pixels: false }));
  });

  it('draws a dialog as Atlas draws a confirmation: the dimming, the window, its title with an icon, message and buttons', async () => {
    const sides = await sideBySide(theme, 500, 300, atlasConfirm(DIALOG), h(Dialog, {
      open: true,
      title: DIALOG.title,
      icon: DIALOG.icon,
      onClose: noop,
      className: 'asi-dialog--confirm',
      footer: [h(Button, { key: 'cancel', type: 'button', variant: 'outline', size: 'sm' }, DIALOG.cancel), h(Button, { key: 'confirm', type: 'button', variant: 'destructive', size: 'sm' }, DIALOG.confirm)],
      children: h('p', { className: 'asi-dialog__message' }, DIALOG.message),
    }));
    await wait(500);
    const backdrop = Object.assign(document.createElement('div'), { className: 'atlas-vtt-plugin atlas-text-dialog-backdrop' });
    backdrop.style.cssText = 'display: none;';
    sides.atlas.append(backdrop);
    const dimming = getComputedStyle(backdrop).backgroundColor;
    const layer = sides.importer.querySelector('.asi-dialog-layer');
    const dimmed = layer ? getComputedStyle(layer).backgroundColor : 'none';
    (sides.atlas.firstElementChild as HTMLElement).style.background = dimming;
    const pairs = [
      ['.atlas-text-dialog', '.asi-dialog'], ['.atlas-text-dialog__header', '.asi-dialog__head'], ['.atlas-text-dialog__title', '.asi-dialog__title'],
      ['.atlas-text-dialog__title svg', '.asi-dialog__title svg'], ['.atlas-text-dialog__header > button', '.asi-dialog__head > button'],
      ['.atlas-text-dialog__body', '.asi-dialog__body'], ['.atlas-text-dialog__message', '.asi-dialog__message'], ['.atlas-text-dialog__footer', '.asi-dialog__foot'],
      ['.atlas-text-dialog__footer > button:first-child', '.asi-dialog__foot > button:first-child'], ['.atlas-text-dialog__footer > button:last-child', '.asi-dialog__foot > button:last-child'],
    ] as const;
    expectNone([...(dimmed === dimming ? [] : [`dimming: ${dimming} | ${dimmed}`]), ...await differences(sides, pairs, [null])]);
  });

  it('draws the cheat sheet as Atlas draws its cheat sheet: window, header, rows, keycaps and footer, with sentence-case headings and muted contrast', async () => {
    const sections = bookCheatSheetSections(false);
    const rootRef = { current: null };
    const panel = { keys: new ScanKeys() } as unknown as Panel;
    const sides = await sideBySide(
      theme,
      500,
      640,
      atlasCheatSheet(t('book.cheatSheet.title'), sections, t('book.cheatSheet.intro'), t('book.cheatSheet.or')),
      h(PanelProvider, { value: panel, children: h(BookCheatSheet, { open: true, onClose: noop, root: rootRef, mac: false }) }),
    );
    await wait(500);
    const layer = sides.importer.querySelector<HTMLElement>('.asi-dialog-layer');
    if (layer) (sides.atlas.firstElementChild as HTMLElement).style.background = getComputedStyle(layer).backgroundColor;
    await page.screenshot({ path: `__screenshots__/cheat-sheet-beside-atlas-${theme}.png` });
    const exactPairs = [
      ['.atlas-cheat-sheet', '.asi-cheat-sheet'],
      ['.atlas-cheat-sheet__header', '.asi-cheat-sheet .asi-dialog__head'],
      ['.atlas-cheat-sheet__header h2', '.asi-cheat-sheet .asi-dialog__title'],
      ['.atlas-cheat-sheet__header h2 svg', '.asi-cheat-sheet .asi-dialog__title svg'],
      ['.atlas-cheat-sheet__header > button', '.asi-cheat-sheet .asi-dialog__head > button'],
      ['.atlas-cheat-sheet__body', '.asi-cheat-sheet .asi-dialog__body'],
      ['.atlas-cheat-sheet__sections', '.asi-cheat-sheet__sections'],
      ['.atlas-cheat-sheet__row dt', '.asi-cheat-sheet__row dt'],
      ['.atlas-cheat-sheet__cap', '.asi-cheat-sheet__cap'],
      ['.atlas-cheat-sheet__footer', '.asi-cheat-sheet .asi-dialog__foot'],
    ] as const;
    // Compare layout & surface properties without whole-panel pixelDiff because headings use sentence case (house rule) and muted contrast.
    expectNone(await differences(sides, exactPairs, [null], { pixels: false }));
    expectNone(await differences(sides, [['.atlas-cheat-sheet__cap', '.asi-cheat-sheet__cap']], [null], { pixels: true }));
    expectNone(await differences(sides, [['.atlas-cheat-sheet__row', '.asi-cheat-sheet__row']], [null, 'hover'], { pixels: false }));
    // Intentional house-rule differences from Atlas's cheat sheet: sentence-case headings and muted contrast (>= 4.5:1).
    const heading = sides.importer.querySelector('.asi-cheat-sheet__section h3');
    const gesture = sides.importer.querySelector('.asi-cheat-sheet__gesture');
    if (!heading || !gesture) throw new Error('missing cheat sheet heading or gesture');
    const muted = getComputedStyle(sides.importer).getPropertyValue('--text-muted').trim();
    const probe = Object.assign(document.createElement('span'), { style: `color: ${muted}` });
    sides.importer.append(probe);
    const mutedRgb = getComputedStyle(probe).color;
    probe.remove();
    expect([getComputedStyle(heading).textTransform, getComputedStyle(heading).color, getComputedStyle(gesture).color]).toEqual(['none', mutedRgb, mutedRgb]);
  });
});
