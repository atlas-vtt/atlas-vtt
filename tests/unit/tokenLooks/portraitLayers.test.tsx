// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TokenPortrait } from '../../../src/app/packages/components/shared/TokenPortrait';
import { createTokenPortrait, dressTokenPortrait } from '../../../src/app/packages/components/shared/tokenPortraitElement';
import { drawPortrait, type PortraitLook } from '../../../src/app/tokenLooks/portraitLayout';
import { resolveShownLook, type LookedToken } from '../../../src/app/tokenLooks/resolveLook';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import type { LookEffect } from '../../../src/app/tokenLooks/lookTypes';
import type { PictureRef } from '../../../src/app/tokenLooks/shownLook';

afterEach(cleanup);

const pictureUrl = (picture: PictureRef): string | null => (picture.kind === 'vault' ? `app://vault/${picture.path}` : `builtin:${picture.ringId}`);
const look = (token: LookedToken): PortraitLook => ({ shown: resolveShownLook(token, null, IRON_RING_ID, shownBuiltInRing), pictureUrl });

const FIRE: LookEffect = { picture: 'fx/fire.webp', span: 2, at: 'behind' };
const SPARK: LookEffect = { picture: 'fx/spark.webp', animation: 'fx/spark.webm', span: 1, at: 'front' };

describe('a portrait in the token\'s own square, as a card shows it', () => {
  it('keeps the token\'s outer edge as its box and lets art zoomed past it overflow', () => {
    const zoomed = look({ look: { ring: null, art: { picture: 'whole.webp', scale: 2, x: 0, y: 0 } } });
    const token = drawPortrait(zoomed, 'art.webp', 'token');
    // Twice the token: half a token past every edge, and nothing shrinks it into the box
    expect(token.style['--atlas-look-clip']).toBe('-50% -50% -50% -50%');
    expect(token.style['--atlas-look-art-x']).toBeUndefined();
    // The whole silhouette shrinks the same token into the box instead
    expect(drawPortrait(zoomed, 'art.webp').style['--atlas-look-clip']).toBeUndefined();
  });

  it('draws the whole art faintly behind only where asked, unclipped, where the art lies', () => {
    const framed = look({ look: { ring: 'atlas:oak', art: { picture: 'whole.webp', scale: 1.5, x: 0.25, y: 0 } } });
    expect(drawPortrait(framed, 'art.webp', 'token').ghost).toBeNull();
    const drawing = drawPortrait(framed, 'art.webp', 'token', true);
    expect(drawing.ghost).toEqual({ '--atlas-look-ghost': '-25% -50% -25% 0%', '--atlas-look-ghost-image': 'url("app://vault/whole.webp")', '--atlas-look-ghost-size': 'contain' });
    expect(drawing.classes).toContain('atlas-token-portrait--layered');
  });
});

describe('a portrait\'s effects', () => {
  it('are drawn as layers, behind ones first, each by its still', () => {
    const drawing = drawPortrait(look({ look: { effects: [SPARK, FIRE] } }), 'art.webp', 'token');
    expect(drawing.effects).toEqual([
      { index: 0, tint: null, behind: true, style: { '--atlas-look-effect': '-50% -50% -50% -50%', '--atlas-look-effect-image': 'url("app://vault/fx/fire.webp")' } },
      { index: 1, tint: null, behind: false, style: { '--atlas-look-effect': '0% 0% 0% 0%', '--atlas-look-effect-image': 'url("app://vault/fx/spark.webp")' } },
    ]);
    expect(drawing.classes).toContain('atlas-token-portrait--layered');
  });

  it('take the token\'s colour where they are tinted, as the map dyes them, and only those', () => {
    const tinted: LookEffect = { ...FIRE, tint: true };
    const red = drawPortrait(look({ look: { ring: null, effects: [tinted, SPARK] }, ringColor: '#f16677' }), 'art.webp');
    const blue = drawPortrait(look({ look: { ring: null, effects: [tinted, SPARK] }, ringColor: '#2563eb' }), 'art.webp');
    expect(red.effects[0]!.style['--atlas-look-effect-tint']).toBe('#f16677');
    expect(blue.effects[0]!.style['--atlas-look-effect-tint']).toBe('#2563eb');
    expect(red.effects[1]!.style['--atlas-look-effect-tint']).toBeUndefined();
    // Without a colour it shows as it is.
    expect(drawPortrait(look({ look: { ring: null, effects: [tinted] } }), 'art.webp').effects[0]!.style['--atlas-look-effect-tint']).toBeUndefined();
  });

  it('belong to the silhouette a portrait fits into its box', () => {
    const drawing = drawPortrait(look({ look: { effects: [FIRE] } }), 'art.webp');
    // Two tokens wide: the token takes the middle half of the box
    expect(drawing.style['--atlas-look-ring']).toBe('25% 25% 25% 25%');
    expect(drawing.effects[0]!.style['--atlas-look-effect']).toBe('0% 0% 0% 0%');
  });

  it('stand behind and in front of the token in the React portrait and in its DOM twin alike', () => {
    const token = look({ look: { effects: [SPARK, FIRE] } });
    const { container } = render(<TokenPortrait src="art.webp" look={token} alt="" />);
    const order = (portrait: Element): string[] => [...portrait.children].map((child) => child.className);
    const expected = ['atlas-token-portrait__effect atlas-token-portrait__effect--behind', 'atlas-token-image-wrapper', 'atlas-token-ring', 'atlas-token-portrait__effect atlas-token-portrait__effect--front'];
    expect(order(container.firstElementChild!)).toEqual(expected);
    const twin = createTokenPortrait(document.body.createDiv(), { src: 'art.webp', alt: '', look: token });
    expect(order(twin)).toEqual(expected);
    // Dressed anew, it lets go of the layers its last look had
    dressTokenPortrait(twin, look({}), 'art.webp');
    expect(order(twin)).toEqual(['atlas-token-image-wrapper', 'atlas-token-ring']);
  });
});

describe('a portrait without art', () => {
  it('shows its ring alone, and a ghost only where it has art', () => {
    const { container } = render(<TokenPortrait src={null} look={look({ look: { ring: 'atlas:oak' } })} alt="" ghost />);
    const portrait = container.firstElementChild!;
    expect([...portrait.children].map((child) => child.className)).toEqual(['atlas-token-ring']);
  });

  it('draws a ghost behind a card\'s token', () => {
    const { container } = render(<TokenPortrait src="art.webp" look={look({})} alt="" fit="token" ghost />);
    const ghost = container.querySelector<HTMLElement>('.atlas-token-portrait__ghost')!;
    expect(ghost.style.getPropertyValue('--atlas-look-ghost-image')).toBe('url("art.webp")');
    expect(container.firstElementChild!.firstElementChild).toBe(ghost);
  });
});
