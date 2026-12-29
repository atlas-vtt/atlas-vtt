// @vitest-environment jsdom
import React, { useRef } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawnTree } from '../../../src/app/online/gmScreen/statblocks/drawnTree';
import { TokenPortrait } from '../../../src/app/packages/components/shared/TokenPortrait';
import { useCardDepthLean } from '../../../src/app/ringPanel/cardDepthLean';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { depthLean, drawPortraitDepth } from '../../../src/app/tokenLooks/portraitDepth';
import type { PortraitLook } from '../../../src/app/tokenLooks/portraitLayout';
import { resolveShownLook, type LookedToken } from '../../../src/app/tokenLooks/resolveLook';
import type { PictureRef } from '../../../src/app/tokenLooks/shownLook';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const pictureUrl = (picture: PictureRef): string | null =>
  (picture.kind === 'vault' ? `app://vault/${picture.path}` : `builtin:${picture.ringId}`);
const look = (token: LookedToken): PortraitLook => ({
  shown: resolveShownLook(token, null, IRON_RING_ID, shownBuiltInRing),
  pictureUrl,
});

describe('portrait depth geometry', () => {
  it('returns null when depth is off and splits radial and conic masks when depth is on', () => {
    expect(drawPortraitDepth(look({ look: { depth: false, over: 'top' } }), 'art.webp', 'token')).toBeNull();
    const drawing = drawPortraitDepth(
      look({ look: { depth: true, background: { colour: '#e0d6c2' }, art: { picture: 'whole.webp', scale: 1.5, x: 0, y: 0 }, over: { at: 0, width: 120 } } }),
      'art.webp',
      'token',
    )!;
    expect(drawing.classes).toEqual(['atlas-token-portrait--depth']);
    expect(drawing.hasBack).toBe(true);
    expect(drawing.style['--atlas-depth-back-shift']).toBe('-10.5cqi');
    expect(drawing.style['--atlas-depth-art-shift']).toBe('8.5cqi');
    expect(drawing.style['--atlas-depth-rim-shade']).toContain('radial-gradient');
    expect(drawing.over?.radialMask).toContain('radial-gradient');
    expect(drawing.over?.artMask).toContain('conic-gradient');
    expect(drawing.over?.artMask).not.toContain('radial-gradient');
  });

  it('uses the lower cropped art shift when framed without overflow, and zero back shift when unframed', () => {
    const cropped = drawPortraitDepth(look({ look: { depth: true } }), 'art.webp', 'token')!;
    expect(cropped.style['--atlas-depth-art-shift']).toBe('3cqi');
    expect(cropped.over).toBeNull();

    const unframed = drawPortraitDepth(look({ look: { depth: true, ring: null, background: { colour: '#222222' } } }), 'art.webp', 'token')!;
    expect(unframed.style['--atlas-depth-art-shift']).toBe('8.5cqi');
    expect(unframed.style['--atlas-depth-back-shift']).toBe('0cqi');
    expect(unframed.style['--atlas-depth-rim-shade']).toBeUndefined();
  });

  it('matches the shader edge lean curve and clamps past the unit disc', () => {
    const edge = depthLean(1, 0);
    expect(edge.x).toBeCloseTo(0.4312, 4);
    expect(edge.y).toBe(0);
    expect(edge.magnitude).toBe(1);
    const far = depthLean(3, 0);
    expect(far.x).toBeCloseTo(edge.x, 6);
    expect(far.magnitude).toBe(1);
  });
});

describe('TokenPortrait depth opt-in', () => {
  const deep = look({ look: { depth: true, background: { picture: 'bg.webp' }, art: { picture: 'whole.webp', scale: 1.4, x: 0, y: 0 }, over: 'top' } });

  it('keeps portraits flat everywhere that does not ask for depth, and leaves drawnTree unchanged', () => {
    const flat = render(<TokenPortrait src="app://vault/goblin.webp" look={deep} alt="" />);
    expect(flat.container.querySelector('.atlas-token-portrait--depth')).toBeNull();
    expect(flat.container.querySelector('.atlas-token-depth__stage')).toBeNull();
    expect(flat.container.querySelector('.atlas-token-depth__ring')).toBeNull();

    const plain = look({ look: { background: { picture: 'bg.webp' }, art: { picture: 'whole.webp', scale: 1.4, x: 0, y: 0 }, over: 'top' } });
    const flatView = render(<div><TokenPortrait src="app://vault/goblin.webp" look={plain} alt="" /></div>);
    const deepView = render(<div><TokenPortrait src="app://vault/goblin.webp" look={deep} alt="" /></div>);
    const read = (el: HTMLElement) => drawnTree(el, () => 'hash').nodes;
    expect(read(deepView.container)).toEqual(read(flatView.container));
  });

  it('mounts depth layers only when both the depth prop and look.depth are set', () => {
    const off = render(<TokenPortrait src="art.webp" look={look({ look: { depth: false, over: 'top' } })} alt="" fit="token" depth />);
    expect(off.container.querySelector('.atlas-token-portrait--depth')).toBeNull();
    off.unmount();

    const on = render(<TokenPortrait src="art.webp" look={deep} alt="" fit="token" depth />);
    expect(on.container.querySelector('.atlas-token-portrait--depth')).not.toBeNull();
    expect(on.container.querySelector('.atlas-token-depth__back')).not.toBeNull();
    expect(on.container.querySelector('.atlas-token-depth__ring')).not.toBeNull();
    // The art over the ring, and its shadows: on the ring, inside it, and beside it.
    expect(on.container.querySelectorAll('.atlas-token-depth__art')).toHaveLength(3);
    expect(on.container.querySelector('.atlas-token-ring .atlas-token-depth__shadow')).not.toBeNull();
  });
});

describe('useCardDepthLean', () => {
  function Card({ enabled, onRender }: { enabled: boolean; onRender: () => void }): React.JSX.Element {
    onRender();
    const portrait = useRef<HTMLDivElement | null>(null);
    const [node, setNode] = React.useState<HTMLDivElement | null>(null);
    useCardDepthLean(node, enabled);
    return (
      <div className="atlas-token-card">
        <div className="atlas-token-card__art">
          <div className="atlas-token-card__image" />
          <div ref={(el) => { portrait.current = el; setNode(el); }} className="atlas-token-portrait atlas-token-portrait--depth" />
        </div>
      </div>
    );
  }

  function mockMatchMedia(reduced: boolean): void {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: reduced,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  }

  function pointer(type: string, props: Record<string, unknown>): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, props);
    return event;
  }

  it('writes custom properties in one rAF with zero React renders, settles on leave, and ignores touch and reduced motion', () => {
    mockMatchMedia(false);
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { frames.push(cb); return frames.length; });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

    let renders = 0;
    const view = render(<Card enabled onRender={() => { renders++; }} />);
    const card = view.container.querySelector<HTMLElement>('.atlas-token-card')!;
    const well = view.container.querySelector<HTMLElement>('.atlas-token-card__art')!;
    const portrait = view.container.querySelector<HTMLElement>('.atlas-token-portrait')!;
    vi.spyOn(well, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 200, height: 200, right: 200, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });

    const beforeRenders = renders;
    // Touch is ignored.
    card.dispatchEvent(pointer('pointermove', { pointerType: 'touch', buttons: 0, clientX: 200, clientY: 100 }));
    expect(frames).toHaveLength(0);

    // Multiple mouse moves coalesce into one rAF and trigger zero React renders.
    card.dispatchEvent(pointer('pointermove', { pointerType: 'mouse', buttons: 0, clientX: 150, clientY: 100 }));
    card.dispatchEvent(pointer('pointermove', { pointerType: 'mouse', buttons: 0, clientX: 200, clientY: 100 }));
    expect(frames).toHaveLength(1);
    frames.shift()!(0);
    expect(renders).toBe(beforeRenders);
    expect(Number(portrait.style.getPropertyValue('--atlas-depth-x'))).toBeCloseTo(depthLean(1, 0).x, 4);
    expect(Number(portrait.style.getPropertyValue('--atlas-depth-y'))).toBeCloseTo(0, 4);

    // Leaving sets settling class and zeroes lean.
    card.dispatchEvent(pointer('pointerleave', { pointerType: 'mouse' }));
    expect(portrait.classList.contains('atlas-token-portrait--depth-settling')).toBe(true);
    expect(portrait.style.getPropertyValue('--atlas-depth-x')).toBe('0');

    // Drag start snaps immediately without settling.
    card.dispatchEvent(pointer('pointermove', { pointerType: 'mouse', buttons: 0, clientX: 200, clientY: 100 }));
    frames.shift()!(0);
    card.querySelector('.atlas-token-card__image')!.dispatchEvent(pointer('pointerdown', { pointerType: 'mouse', buttons: 1 }));
    expect(portrait.classList.contains('atlas-token-portrait--depth-settling')).toBe(false);
    expect(portrait.style.getPropertyValue('--atlas-depth-x')).toBe('0');

    // So does a finger put down where a mouse had been.
    card.dispatchEvent(pointer('pointermove', { pointerType: 'mouse', buttons: 0, clientX: 200, clientY: 100 }));
    frames.shift()!(0);
    card.dispatchEvent(pointer('pointerdown', { pointerType: 'touch', buttons: 1 }));
    expect(portrait.style.getPropertyValue('--atlas-depth-x')).toBe('0');

    // Reduced motion blocks leaning.
    view.unmount();
    mockMatchMedia(true);
    const calm = render(<Card enabled onRender={() => undefined} />);
    const calmCard = calm.container.querySelector<HTMLElement>('.atlas-token-card')!;
    calmCard.dispatchEvent(pointer('pointermove', { pointerType: 'mouse', buttons: 0, clientX: 200, clientY: 100 }));
    expect(frames).toHaveLength(0);
    act(() => calm.rerender(<Card enabled={false} onRender={() => undefined} />));
  });
});
