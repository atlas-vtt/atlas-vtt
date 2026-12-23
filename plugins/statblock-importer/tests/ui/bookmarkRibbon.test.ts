// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { RIBBON_DROP_EASING, RIBBON_DROP_MS, RIBBON_RETRACT_EASING, RIBBON_RETRACT_MS } from '../../src/read/bookmarkRibbon';
import type { TurnSlot } from '../../src/read/pageTurn';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { BookmarkRibbon } from '../../src/ui/read/BookmarkRibbon';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { declarations } from '../support/stylesheet';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

interface FakeAnimation {
  readonly keyframes: Keyframe[];
  readonly options: KeyframeAnimationOptions;
  progress: number | null;
  cancelled: boolean;
  onfinish: (() => void) | null;
  cancel: () => void;
  effect: { getComputedTiming: () => { progress: number | null } };
}

let animations: FakeAnimation[];
let reduced: boolean;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  animations = [];
  reduced = false;
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value: (keyframes: Keyframe[], options: KeyframeAnimationOptions = {}) => {
      const animation: FakeAnimation = {
        keyframes,
        options,
        progress: 0,
        cancelled: false,
        onfinish: null,
        cancel: () => void (animation.cancelled = true),
        effect: { getComputedTiming: () => ({ progress: animation.progress }) },
      };
      animations.push(animation);
      return animation;
    },
  });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduce'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'animate');
});

function mountRibbon(initialBookmarks: readonly number[], page = 2, side: TurnSlot = 'right') {
  const store = createStore(() => ({ highlights: [], bookmarks: initialBookmarks }));
  const { session } = sessionStandIn({ reader: { store } }, { extracted: false });
  const render = (nextPage = page, nextSide = side): void => {
    act(() => {
      root.render(
        React.createElement(PanelProvider, {
          value: panelOf(session),
          children: React.createElement(BookmarkRibbon, { page: nextPage, size: { width: 612, height: 792 }, side: nextSide }),
        }),
      );
    });
  };
  render();
  return {
    setBookmarks: (bookmarks: readonly number[]) => act(() => store.setState({ bookmarks })),
    render,
  };
}

describe('BookmarkRibbon component and motion', () => {
  it('renders nothing for an unbookmarked page and marks a present ribbon as aria-hidden decoration', () => {
    mountRibbon([]);
    expect(host.querySelector('.asi-bookmark-ribbon')).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    mountRibbon([2], 2, 'right');
    const ribbon = host.querySelector('.asi-bookmark-ribbon');
    expect(ribbon).not.toBeNull();
    expect(ribbon?.getAttribute('aria-hidden')).toBe('true');
    expect(ribbon?.getAttribute('data-side')).toBe('right');
    // Arriving on an already-bookmarked page plays no animation.
    expect(animations).toHaveLength(0);
  });

  it('drops down when bookmarked on a visible page and retracts up before unmounting when removed', () => {
    const { setBookmarks } = mountRibbon([]);
    setBookmarks([2]);
    expect(host.querySelector('.asi-bookmark-ribbon')).not.toBeNull();
    expect(animations).toHaveLength(1);
    expect(animations[0]?.keyframes).toEqual([{ transform: 'translateY(-100%)' }, { transform: 'translateY(0%)' }]);
    expect(animations[0]?.options).toMatchObject({ duration: RIBBON_DROP_MS, easing: RIBBON_DROP_EASING, fill: 'both' });

    act(() => animations[0]?.onfinish?.());
    expect(animations[0]?.cancelled).toBe(true);
    expect(host.querySelector('.asi-bookmark-ribbon')).not.toBeNull();

    setBookmarks([]);
    expect(animations).toHaveLength(2);
    expect(animations[1]?.keyframes).toEqual([{ transform: 'translateY(0%)' }, { transform: 'translateY(-100%)' }]);
    expect(animations[1]?.options).toMatchObject({ duration: RIBBON_RETRACT_MS, easing: RIBBON_RETRACT_EASING, fill: 'both' });
    // Stays in DOM until the retract finishes, then unmounts cleanly.
    expect(host.querySelector('.asi-bookmark-ribbon')).not.toBeNull();
    act(() => animations[1]?.onfinish?.());
    expect(host.querySelector('.asi-bookmark-ribbon')).toBeNull();
  });

  it('interrupts smoothly from the current offset when toggled rapidly mid-flight', () => {
    const { setBookmarks } = mountRibbon([]);
    setBookmarks([2]);
    const drop = animations[0];
    if (!drop) throw new Error('expected drop animation');
    drop.progress = 0.4;

    setBookmarks([]);
    expect(drop.cancelled).toBe(true);
    const retract = animations[1];
    expect(retract?.keyframes).toEqual([{ transform: 'translateY(-60%)' }, { transform: 'translateY(-100%)' }]);
    expect(retract?.options.duration).toBe(Math.round(RIBBON_RETRACT_MS * 0.4));

    if (!retract) throw new Error('expected retract animation');
    retract.progress = 0.5;
    setBookmarks([2]);
    expect(retract.cancelled).toBe(true);
    const redrop = animations[2];
    expect(redrop?.keyframes).toEqual([{ transform: 'translateY(-80%)' }, { transform: 'translateY(0%)' }]);
    expect(redrop?.options.duration).toBe(Math.round(RIBBON_DROP_MS * 0.8));
    // Re-toggling back on keeps the ribbon mounted.
    expect(host.querySelector('.asi-bookmark-ribbon')).not.toBeNull();
  });

  it('plays no animation when navigating to a bookmarked page or under reduced motion', () => {
    const { render } = mountRibbon([3], 2, 'right');
    expect(host.querySelector('.asi-bookmark-ribbon')).toBeNull();
    render(3, 'left');
    expect(host.querySelector('.asi-bookmark-ribbon')?.getAttribute('data-side')).toBe('left');
    expect(animations).toHaveLength(0);

    reduced = true;
    act(() => root.unmount());
    root = createRoot(host);
    const { setBookmarks } = mountRibbon([]);
    setBookmarks([2]);
    expect(host.querySelector('.asi-bookmark-ribbon')).not.toBeNull();
    expect(animations).toHaveLength(0);
    setBookmarks([]);
    expect(host.querySelector('.asi-bookmark-ribbon')).toBeNull();
    expect(animations).toHaveLength(0);
  });

  it('clips at the page top edge and lets pointer events pass through in the stylesheet', () => {
    const container = declarations('.asi-importer .asi-bookmark-ribbon');
    expect(container).toEqual(expect.arrayContaining(['overflow: hidden', 'pointer-events: none']));
    expect(declarations('.asi-importer .asi-bookmark-ribbon__mark')).toContain('pointer-events: none');
  });
});
