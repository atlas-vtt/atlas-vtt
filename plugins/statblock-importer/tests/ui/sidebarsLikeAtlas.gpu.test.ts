import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { dragHandleAt } from '../../src/panels/panelPointer';
import { stageStyles } from '../support/kitStage';
import { screenPixels } from '../support/screenPixels';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';

/**
 * A book's side panel and the token tool's panel, docked in a wide panel, as Atlas's asset manager draws its sidebar
 * rail by its own rules (`fixtures/atlasKit.css`), under the same theme: the same ground and text colour, the same inset
 * and space between sections, no line of their own; each runs the panel's whole height at its edge, the tools of both
 * rows start beside the side panel, and the window buttons keep their corner over the tool's panel, its list beginning
 * under them. Their blank parts move a floating panel; a list or a control in them does not.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 860);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
  document.querySelectorAll('.atlas-vtt-plugin').forEach((element) => element.remove());
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

const rect = (element: Element | null): DOMRect => {
  if (!element) throw new Error('missing');
  return element.getBoundingClientRect();
};

/** Atlas's asset manager window beside the book, in the book's theme: its sidebar rail of two sections, its header, its body. */
function atlasWindow(opened: ToolBook): HTMLElement {
  stageStyles();
  const holder = opened.frame.parentElement!.appendChild(document.createElement('div'));
  holder.className = 'atlas-vtt-plugin';
  holder.style.cssText = 'position: fixed; left: 0; top: 0; width: 600px; height: 300px; visibility: hidden';
  holder.innerHTML = '<div class="atlas-asset-manager-container"><aside class="atlas-asset-manager-sidebar"><div class="atlas-asset-manager-sidebar-content"><div class="section" style="height: 32px"></div><div class="section" style="height: 20px"></div></div></aside><header class="atlas-asset-manager-header"></header><div class="atlas-asset-manager-body"></div></div>';
  return holder;
}

async function opened(theme: Theme, tokens: boolean, mode: 'floating' | 'full' = 'floating'): Promise<ToolBook> {
  const at = await openToolBook({ mode, width: 1180, height: 760, page: 1, layout: 'spread', theme });
  book = at;
  await settle();
  if (tokens) {
    act(() => at.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)!.click());
    await settle();
  }
  return at;
}

/** The panel's box inside its border. */
function inner(at: ToolBook): { left: number; top: number; right: number; bottom: number } {
  const box = rect(at.frame);
  const border = parseFloat(getComputedStyle(at.frame).borderTopWidth);
  return { left: box.left + border, top: box.top + border, right: box.right - border, bottom: box.bottom - border };
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.5;

describe('the docked side panels', () => {
  for (const theme of ['dark', 'light'] as Theme[]) {
    it(`have the ground, text colour, inset and section spacing of Atlas's sidebar rail and no line, ${theme}`, async () => {
      const at = await opened(theme, true);
      const atlas = atlasWindow(at);
      const rail = getComputedStyle(atlas.querySelector('.atlas-asset-manager-sidebar')!);
      const content = getComputedStyle(atlas.querySelector('.atlas-asset-manager-sidebar-content')!);
      const side = at.host.querySelector('.asi-reader-side')!;
      const end = at.host.querySelector('.asi-reader-end')!;
      const style = getComputedStyle(side);
      const tabs = rect(side.querySelector('.asi-reader-side__tabs'));
      const search = rect(side.querySelector('.asi-reader-side__tabs + *'));
      const sections = [...atlas.querySelectorAll('.section')].map(rect);
      const endList = getComputedStyle(end.querySelector('.asi-token-list')!);
      const foot = getComputedStyle(end.querySelector('.asi-token-foot')!);
      const seen = {
        ground: [style.backgroundColor, getComputedStyle(end).backgroundColor],
        text: [style.color, getComputedStyle(end).color],
        inset: [style.paddingLeft, style.paddingRight, style.paddingBottom, endList.paddingLeft, endList.paddingRight, foot.paddingLeft, foot.paddingBottom],
        // The rail's inset at its top as at its sides: its first row stands that far under the panel's edge, level with
        // the top row's buttons, which stand the panel's one inset under it too.
        top: rect(side.querySelector('.asi-reader-side__tabs')).top - rect(at.host.querySelector('.asi-book-header__start .btn')).top,
        above: style.paddingTop,
        gap: search.top - tabs.bottom,
        lines: [side, end].flatMap((each) => ['Top', 'Right', 'Bottom', 'Left'].map((edge) => getComputedStyle(each).getPropertyValue(`border-${edge.toLowerCase()}-width`))),
        beside: getComputedStyle(at.host.querySelector('.asi-reader__spread')!).backgroundColor,
      };
      const atlasGap = (sections[1]?.top ?? 0) - (sections[0]?.bottom ?? 0);
      expect(seen, JSON.stringify(seen)).toEqual({
        ground: [rail.backgroundColor, rail.backgroundColor],
        text: [rail.color, rail.color],
        inset: Array.from({ length: 7 }, () => content.paddingTop),
        top: 0,
        above: content.paddingTop,
        gap: atlasGap,
        lines: Array.from({ length: 8 }, () => '0px'),
        beside: getComputedStyle(atlas.querySelector('.atlas-asset-manager-container')!).backgroundColor,
      });
      // On screen too: an empty part of the side panel lays Atlas's rail's pixels. The book has no outline, so the panel
      // opens on its pages, which fill it; its bookmarks, none here, leave it empty.
      act(() => [...side.querySelectorAll<HTMLElement>('.asi-reader-side__tabs button')].find((button) => button.textContent === t('reader.side.bookmarks'))?.click());
      await settle();
      atlas.style.visibility = 'visible';
      atlas.style.left = `${inner(at).right + 8}px`;
      const pixel = await screenPixels();
      const ours = rect(side);
      const theirs = rect(atlas.querySelector('.atlas-asset-manager-sidebar'));
      expect(pixel(ours.left + 40, ours.bottom - 40)).toEqual(pixel(theirs.left + 40, theirs.bottom - 40));
    });
  }

  for (const mode of ['floating', 'full'] as const) {
    it(`each run the panel's whole height at its edge, rounded with its corners, ${mode}`, async () => {
      const at = await opened('dark', true, mode);
      const box = inner(at);
      const side = rect(at.host.querySelector('.asi-reader-side'));
      const end = rect(at.host.querySelector('.asi-reader-end'));
      const seen = { side: [side.left, side.top, side.bottom], end: [end.right, end.top, end.bottom] };
      expect([near(side.left, box.left), near(side.top, box.top), near(side.bottom, box.bottom), near(end.right, box.right), near(end.top, box.top), near(end.bottom, box.bottom)], JSON.stringify({ seen, box })).toEqual([true, true, true, true, true, true]);
      // The panel's corner inside its border, as the panel publishes it.
      const probe = at.host.appendChild(document.createElement('div'));
      probe.style.borderRadius = 'var(--atlas-panel-inner-radius)';
      const radius = getComputedStyle(probe).borderTopLeftRadius;
      probe.remove();
      const corners = [getComputedStyle(at.host.querySelector('.asi-reader-side')!), getComputedStyle(at.host.querySelector('.asi-reader-end')!)].flatMap((each) => [each.borderTopLeftRadius, each.borderBottomLeftRadius, each.borderTopRightRadius, each.borderBottomRightRadius]);
      expect(corners).toEqual([radius, radius, '0px', '0px', '0px', '0px', radius, radius]);
    });
  }

  it('have the tools of both rows start beside the side panel, and at the panel\'s edge while it is hidden', async () => {
    const at = await opened('dark', false);
    const firsts = (): number[] => [rect(at.host.querySelector('.asi-book-header__start .btn')).left, rect(at.host.querySelector('.asi-reader-bar .btn')).left];
    const side = rect(at.host.querySelector('.asi-reader-side'));
    const docked = firsts();
    act(() => at.host.querySelector<HTMLButtonElement>(`[aria-label="${t('reader.side.hide')}"]`)!.click());
    await settle();
    const hidden = firsts();
    const said = JSON.stringify({ docked, hidden, side: side.right, edge: inner(at).left });
    expect(docked.map((left) => left - side.right), said).toEqual([12, 12]);
    expect(hidden.map((left) => left - inner(at).left), said).toEqual([12, 12]);
  });

  it('keep the window buttons in the panel\'s corner, on the tool\'s panel, its list beginning under them', async () => {
    const at = await opened('dark', false);
    const buttons = (): DOMRect[] => [...at.frame.querySelectorAll('.asi-panel__button')].map(rect);
    const fromCorner = (): number[][] => buttons().map((each) => [rect(at.frame).right - each.right, each.top - rect(at.frame).top]);
    const before = fromCorner();
    act(() => at.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)!.click());
    await settle();
    const after = fromCorner();
    const end = rect(at.host.querySelector('.asi-reader-end'));
    const first = rect(at.host.querySelector('.asi-reader-end .asi-token-list__track, .asi-reader-end .asi-token-empty'));
    const lowest = Math.max(...buttons().map((each) => each.bottom));
    const said = JSON.stringify({ before, after, end: [end.left, end.top], first: first.top, lowest });
    expect(after, said).toEqual(before);
    expect([buttons().every((each) => each.left >= end.left), first.top >= lowest], said).toEqual([true, true]);
  });

  it('move a floating panel from their blank parts, never from a list, control or resize handle in them', async () => {
    const at = await opened('dark', true);
    const side = at.host.querySelector('.asi-reader-side')!;
    const end = at.host.querySelector('.asi-reader-end')!;
    const handles = [side, end, side.querySelector('.asi-reader-side__body'), side.querySelector('.asi-reader-side__tabs button'), side.querySelector('.asi-reader-side__resize'), end.querySelector('.asi-token-list')].map((each) => dragHandleAt(each, at.host));
    expect(handles).toEqual([side, end, null, null, null, null]);
  });
});
