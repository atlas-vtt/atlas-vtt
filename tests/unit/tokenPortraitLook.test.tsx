// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { tokenLooks } from '../../src/app/api/extensionPoints';
import { TokenPortrait, type PortraitLook } from '../../src/app/packages/components/shared/TokenPortrait';
import { createTokenPortrait, portraitLookOf, usePortraitLook } from '../../src/app/packages/components/shared/tokenPortraitElement';

afterEach(() => {
  cleanup();
  tokenLooks.clear();
});

const look: PortraitLook = {
  under: [{ image: 'backdrop.png', span: 1, of: 'art' }],
  over: [{ image: 'frame.png', span: 1.2, tint: true }, { image: 'crest.png', span: 0.5 }],
  hideRing: true,
  artShare: 0.5,
};

function expectLook(portrait: HTMLElement, form: 'react' | 'dom'): void {
  // The plugin draws the ring: Atlas' is unseen (kept in the React tree, which a device's statblock is drawn from
  // without the plugin's pictures; left out of the DOM form), and the art fills the share of it the plugin named.
  const ring = portrait.querySelector<HTMLElement>('.atlas-token-ring');
  if (form === 'react') expect(ring!.style.display).toBe('none');
  else expect(ring).toBeNull();
  expect(portrait.querySelector<HTMLElement>('.atlas-token-image-wrapper')!.style.inset).toBe('25%');
  // Under the art, then the art, then what lies over the ring.
  expect([...portrait.children].map((child) => child.className.trim()).filter((name) => name !== 'atlas-token-ring'))
    .toEqual(['atlas-token-look atlas-token-look--under', 'atlas-token-image-wrapper', 'atlas-token-look atlas-token-look--over']);
  // A picture sized by the art is as wide as the art's share of the portrait; one sized by the ring, as its span.
  const under = portrait.querySelector<HTMLElement>('.atlas-token-look--under .atlas-token-look__layer')!;
  expect(under.style.width).toBe('50%');
  const [frame, crest] = [...portrait.querySelectorAll<HTMLElement>('.atlas-token-look--over .atlas-token-look__layer')];
  expect(frame!.style.width).toBe('120%');
  expect(crest!.style.width).toBe('50%');
  // A tinted picture takes the token's ring colour.
  expect(frame!.classList.contains('atlas-token-look__layer--tinted')).toBe(true);
  expect(frame!.style.getPropertyValue('--atlas-token-ring-color')).toBe('#aa0000');
  expect(crest!.classList.contains('atlas-token-look__layer--tinted')).toBe(false);
}

it('draws a plugin\'s look on a portrait as the map draws it on the token, in both forms of the portrait', () => {
  const view = render(<TokenPortrait src="paladin.webp" alt="" ringColor="#aa0000" look={look} />);
  expectLook(view.container.querySelector<HTMLElement>('.atlas-token-portrait')!, 'react');
  expectLook(createTokenPortrait(document.body.createDiv(), { src: 'paladin.webp', alt: '', showRing: true, ringColor: '#aa0000', look }), 'dom');

  // Without a look the portrait is Atlas' own.
  view.rerender(<TokenPortrait src="paladin.webp" alt="" ringColor="#aa0000" />);
  expect(view.container.querySelector<HTMLElement>('.atlas-token-ring')!.style.display).toBe('');
  expect(view.container.querySelector('.atlas-token-look')).toBeNull();
  expect(view.container.querySelector<HTMLElement>('.atlas-token-image-wrapper')!.style.inset).toBe('');
});

it('asks the plugins with what a portrait knows of its token, and again when their answers change', () => {
  expect(portraitLookOf({ imagePath: 'art/paladin.webp' })).toBeUndefined();
  const asked: unknown[] = [];
  let hideRing = true;
  tokenLooks.add((token) => {
    asked.push(token);
    return token.imagePath === 'art/paladin.webp' ? { layers: [{ image: 'frame.png', span: 1 }], hideRing } : null;
  });
  const { result } = renderHook(() => usePortraitLook({ id: 't1', imagePath: 'art/paladin.webp', ringColor: '#aa0000', showRing: true }));
  expect(asked.at(-1)).toEqual({ id: 't1', imagePath: 'art/paladin.webp', ringColor: '#aa0000', showRing: true });
  expect(result.current).toMatchObject({ over: [{ image: 'frame.png', span: 1 }], hideRing: true });
  // A token the plugin leaves alone has no look, and a portrait of no token asks nothing.
  expect(portraitLookOf({ imagePath: 'art/goblin.webp' })).toBeUndefined();
  expect(renderHook(() => usePortraitLook(null)).result.current).toBeUndefined();

  hideRing = false;
  act(() => tokenLooks.changed());
  expect(result.current).toMatchObject({ hideRing: false });
});
