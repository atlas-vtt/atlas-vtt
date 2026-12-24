// @vitest-environment jsdom
import '../setup/obsidianDom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HIDE_AFTER_MS } from '../../src/app/ui/overlayScrollbars/OverlayScrollbar';
import { OverlayScrollbars } from '../../src/app/ui/overlayScrollbars/OverlayScrollbars';
import { atlasScrollHost, canDrawOverlayScrollbars, containsItsPositioned } from '../../src/app/ui/overlayScrollbars/scrollAreas';
import { thumbGeometry } from '../../src/app/ui/overlayScrollbars/thumbGeometry';

describe('thumbGeometry', () => {
  it('has no thumb while the content fits', () => {
    expect(thumbGeometry(300, 300, 290)).toBeNull();
  });

  it('sizes the thumb by the share of the content in view, and its travel by the rest of the track', () => {
    expect(thumbGeometry(1000, 250, 400)).toEqual({ size: 100, travel: 300 });
  });

  it('keeps a long list grabbable', () => {
    expect(thumbGeometry(100_000, 250, 400)).toEqual({ size: 24, travel: 376 });
  });
});

describe('atlasScrollHost', () => {
  it.each([
    ['div', 'atlas-list', true],
    ['section', 'pane atlas-list', true],
    ['div', 'language-atlas-statblock', false],
    ['div', 'cm-scroller', false],
    ['textarea', 'atlas-input', false],
    ['ul', 'atlas-list', false],
  ])('<%s class="%s"> is a host: %s', (tag, cls, host) => {
    const element = document.createElement(tag);
    element.className = cls;
    expect(atlasScrollHost(element) === element).toBe(host);
  });

  it('tells an area that contains its positioned content from one that does not', () => {
    const element = document.createElement('div');
    document.body.append(element);
    expect(containsItsPositioned(getComputedStyle(element))).toBe(false);
    element.style.position = 'relative';
    expect(containsItsPositioned(getComputedStyle(element))).toBe(true);
    element.remove();
  });
});

describe('canDrawOverlayScrollbars', () => {
  const windowWith = (supports?: (condition: string) => boolean): { CSS?: { supports(condition: string): boolean } } => ({ ...(supports && { CSS: { supports } }) });

  it('draws them where the web view places by an anchor and moves by a scroll timeline', () => {
    const asked: string[] = [];
    expect(canDrawOverlayScrollbars(windowWith((condition) => { asked.push(condition); return true; }))).toBe(true);
    expect(asked).toEqual(['(anchor-name: --a) and (animation-timeline: --a)']);
  });

  it('draws none where it does not (before iPadOS 26), or cannot be asked', () => {
    expect(canDrawOverlayScrollbars(windowWith(() => false))).toBe(false);
    expect(canDrawOverlayScrollbars(windowWith())).toBe(false);
    expect(canDrawOverlayScrollbars(null)).toBe(false);
  });
});

describe('OverlayScrollbars', () => {
  let scrollbars: OverlayScrollbars;

  /** An area of 200 px showing 1000 px of content. */
  function area(cls = 'atlas-list', style: Record<string, string> = { 'overflow-y': 'auto' }): HTMLElement {
    const element = document.body.createDiv({ cls });
    element.setCssProps(style);
    element.createDiv({ text: 'row' });
    Object.defineProperties(element, {
      scrollHeight: { configurable: true, get: () => 1000 },
      clientHeight: { configurable: true, get: () => 200 },
      scrollWidth: { configurable: true, get: () => 300 },
      clientWidth: { configurable: true, get: () => 300 },
    });
    return element;
  }

  const frame = (element: HTMLElement): Element | null | undefined => element.shadowRoot?.querySelector('[part~="frame"]');
  const parts = (element: HTMLElement): string => frame(element)?.getAttribute('part') ?? '';

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    scrollbars = new OverlayScrollbars(document);
  });

  afterEach(() => {
    scrollbars.destroy();
    document.body.empty();
    vi.useRealTimers();
  });

  it('draws the scrollbar of an area that scrolls, shows it and fades it a second later', () => {
    const element = area();
    element.dispatchEvent(new Event('scroll'));
    expect(element.hasAttribute('data-atlas-scrollbar')).toBe(true);
    // The area's own children stay as they are; they render through the shadow root's slot.
    expect(element.children).toHaveLength(1);
    expect(element.shadowRoot?.querySelector('slot')).not.toBeNull();
    // The thumbs' motion is an adopted stylesheet: Obsidian's review refuses a `<style>` element.
    expect(element.shadowRoot?.querySelector('style')).toBeNull();
    expect(element.shadowRoot?.adoptedStyleSheets).toHaveLength(1);
    vi.advanceTimersToNextFrame();
    expect(parts(element)).toBe('frame shown');
    const thumb = element.shadowRoot!.querySelector<HTMLElement>('[part~="thumb-y"]')!;
    expect(thumb.hidden).toBe(false);
    expect(frame(element)!.getAttribute('style')).toContain('--atlas-scrollbar-thumb-y: 40px');
    expect(element.shadowRoot!.querySelector<HTMLElement>('[part~="thumb-x"]')!.hidden).toBe(true);
    vi.advanceTimersByTime(HIDE_AFTER_MS);
    expect(parts(element)).toBe('frame');
  });

  describe('under the pointer', () => {
    /** The pointer at `x`, `y` of the page, over `target`; the areas lie at its corner, 300 px wide and 200 px high. */
    const pointer = (target: Element, type: string, x: number, y = 100, init: MouseEventInit & { pointerType?: string } = {}): void => {
      const { pointerType = 'mouse', ...rest } = init;
      target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, composed: true, clientX: x, clientY: y, relatedTarget: document.body, ...rest }), { pointerType }));
      vi.advanceTimersToNextFrame();
    };

    it('shows nothing while it crosses or rests in the area, and the scrollbar as long as it is at its edge', () => {
      const element = area();
      const row = element.firstElementChild!;
      pointer(row, 'pointerover', 20);
      pointer(row, 'pointermove', 150);
      expect(element.shadowRoot).toBeNull();
      pointer(row, 'pointermove', 295);
      expect(parts(element)).toBe('frame shown');
      vi.advanceTimersByTime(HIDE_AFTER_MS * 5);
      expect(parts(element)).toBe('frame shown');
      pointer(row, 'pointermove', 150);
      vi.advanceTimersByTime(HIDE_AFTER_MS);
      expect(parts(element)).toBe('frame');
      pointer(row, 'pointermove', 160);
      expect(parts(element)).toBe('frame');
    });

    it('lets go of the scrollbar when it leaves from the edge, out of the area or out of the window', () => {
      const element = area();
      const row = element.firstElementChild!;
      for (const leave of [() => pointer(document.body, 'pointerover', 400), () => pointer(row, 'pointerout', 299, 100, { relatedTarget: null })]) {
        pointer(row, 'pointerover', 295);
        expect(parts(element)).toBe('frame shown');
        leave();
        vi.advanceTimersByTime(HIDE_AFTER_MS);
        expect(parts(element)).toBe('frame');
      }
    });

    it('shows none for a touch, a drag, an area whose content fits, or the edge it does not scroll along', () => {
      const element = area();
      const row = element.firstElementChild!;
      pointer(row, 'pointerover', 295, 100, { pointerType: 'touch' });
      pointer(row, 'pointerover', 150);
      pointer(row, 'pointermove', 295, 100, { buttons: 1 });
      pointer(row, 'pointermove', 150, 198);
      expect(element.shadowRoot).toBeNull();
      const short = area();
      Object.defineProperty(short, 'scrollHeight', { configurable: true, get: () => 200 });
      pointer(short.firstElementChild!, 'pointerover', 295);
      expect(short.shadowRoot).toBeNull();
    });
  });

  it('marks the frame of a positioned area, which moves it back by what the area scrolled', () => {
    const element = area('atlas-list', { 'overflow-y': 'auto', position: 'relative' });
    element.dispatchEvent(new Event('scroll'));
    vi.advanceTimersToNextFrame();
    expect(parts(element)).toBe('frame contained shown');
  });

  it('leaves alone what is not an Atlas scroll area, and an area that scrolls bare', () => {
    const plain = area('cm-scroller');
    const hidden = area('atlas-list', { 'overflow-y': 'hidden' });
    const bare = area('atlas-list', { 'overflow-y': 'auto', '--atlas-scrollbar': 'none' });
    for (const element of [plain, hidden, bare]) element.dispatchEvent(new Event('scroll'));
    vi.advanceTimersToNextFrame();
    for (const element of [plain, hidden, bare]) expect(element.shadowRoot).toBeNull();
  });

  it('shows nothing for an area whose content fits', () => {
    const element = area();
    Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => 200 });
    element.dispatchEvent(new Event('scroll'));
    vi.advanceTimersToNextFrame();
    expect(parts(element)).toBe('frame');
  });

  it('takes its scrollbars away when it is destroyed', () => {
    const element = area();
    element.dispatchEvent(new Event('scroll'));
    vi.advanceTimersToNextFrame();
    scrollbars.destroy();
    expect(element.hasAttribute('data-atlas-scrollbar')).toBe(false);
    expect(frame(element)).toBeNull();
    expect(element.shadowRoot?.adoptedStyleSheets).toHaveLength(0);
    // A new start (Atlas reloaded) finds the shadow root it made before.
    scrollbars = new OverlayScrollbars(document);
    element.dispatchEvent(new Event('scroll'));
    vi.advanceTimersToNextFrame();
    expect(parts(element)).toBe('frame shown');
  });
});
