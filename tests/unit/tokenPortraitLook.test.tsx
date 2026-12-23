// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TokenPortrait } from '../../src/app/packages/components/shared/TokenPortrait';
import { TokenLookPortrait } from '../../src/app/packages/components/shared/TokenLookPortrait';
import { createTokenPortrait, dressTokenPortrait } from '../../src/app/packages/components/shared/tokenPortraitElement';
import { createFollowedTokenPortrait } from '../../src/app/packages/components/shared/followedTokenPortrait';
import { drawnTree } from '../../src/app/online/gmScreen/statblocks/drawnTree';
import type { TokenAsset } from '../../src/app/services/AssetService';
import { TokenLookResolver } from '../../src/app/services/tokenLooks/TokenLookResolver';
import { shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { installLookSource } from '../../src/app/tokenLooks/lookSource';
import type { PortraitLook } from '../../src/app/tokenLooks/portraitLayout';
import { libraryTokenSubject, portraitLookOf } from '../../src/app/tokenLooks/portraitLook';
import { resolveShownLook } from '../../src/app/tokenLooks/resolveLook';
import type { PictureRef, ShownRing } from '../../src/app/tokenLooks/shownLook';

const SUN: ShownRing = {
  id: 'ring_sun', builtIn: false, picture: { kind: 'vault', path: 'atlas-vtt/rings/sun.webp' }, animation: null,
  opening: { x: 0, y: 0, radius: 0.75 }, aspect: 1, shape: null, span: 1.25, recolours: true, background: null,
};
const ringOf = (id: string): ShownRing | null => (id === SUN.id ? SUN : shownBuiltInRing(id));
const pictureUrl = (picture: PictureRef): string | null => (picture.kind === 'vault' ? `app://vault/${picture.path}` : `builtin:${picture.ringId}`);

/** A GM's vault: its library tokens, which can change, and the vault's own ring beside the built-in ones. */
function library(tokens: TokenAsset[]): { change(next: TokenAsset[]): void; stop: () => void } {
  let shown = tokens;
  const listeners = new Set<() => void>();
  const stop = installLookSource(new TokenLookResolver({
    libraryTokens: () => shown,
    onLibraryChange: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    ring: ringOf,
    onRingsChange: () => () => undefined,
    defaultRing: () => 'atlas:iron',
    onDefaultRingChange: () => () => undefined,
    vaultUrl: (path) => `app://vault/${path}`,
  }));
  return { change: (next) => { shown = next; for (const listener of listeners) listener(); }, stop };
}

const goblin = (look: TokenAsset['look']): TokenAsset => ({ id: 'goblin', type: 'token', name: 'Goblin', tags: [], collection: 'c', createdAt: 0, modifiedAt: 0, imagePath: 'art/goblin.webp', look });

const stops: (() => void)[] = [];
afterEach(() => {
  cleanup();
  for (const stop of stops.splice(0)) stop();
  document.body.empty();
});

/** A portrait's elements as the stylesheet and a device read them: classes, custom properties, the ring's colour, the art. */
function shape(portrait: Element): unknown {
  const ring = portrait.querySelector<HTMLElement>(':scope > .atlas-token-ring');
  return {
    classes: [...portrait.classList].sort(),
    style: (portrait as HTMLElement).getAttribute('style') ?? '',
    ring: ring ? ring.style.getPropertyValue('--atlas-token-ring-color') : null,
    art: portrait.querySelector('.atlas-token-image-wrapper img')?.getAttribute('src'),
  };
}

describe('a token portrait', () => {
  const looks: [string, PortraitLook][] = [
    ['iron', { shown: resolveShownLook({}, null, 'atlas:iron', ringOf), pictureUrl }],
    ['iron in a colour', { shown: resolveShownLook({ ringColor: '#aa0000' }, null, 'atlas:iron', ringOf), pictureUrl }],
    ['no ring', { shown: resolveShownLook({ showRing: false }, null, 'atlas:iron', ringOf), pictureUrl }],
    ['an own ring on a background', { shown: resolveShownLook({ look: { ring: 'ring_sun', background: { colour: '#123456' } }, ringColor: '#2563eb' }, null, 'atlas:iron', ringOf), pictureUrl }],
  ];

  it.each(looks)('wearing %s is built alike by React and by the DOM', (_, look) => {
    const view = render(<TokenPortrait src="art.webp" alt="" look={look} />);
    const dom = createTokenPortrait(document.body.createDiv(), { src: 'art.webp', alt: '', look });
    expect(shape(dom)).toEqual(shape(view.container.firstElementChild!));
  });

  it('without a look is the portrait it always was: the stylesheet\'s iron ring, only its colour inline, or none', () => {
    const [iron, coloured, none] = looks.map(([, look]) => createTokenPortrait(document.body.createDiv(), { src: 'art.webp', alt: '', look }));
    expect(shape(iron!)).toEqual({ classes: ['atlas-token-portrait'], style: '', ring: '', art: 'art.webp' });
    expect(shape(coloured!)).toEqual({ classes: ['atlas-token-portrait'], style: '', ring: '#aa0000', art: 'art.webp' });
    expect(shape(none!)).toEqual({ classes: ['atlas-token-portrait', 'atlas-token-portrait--unframed'], style: '', ring: null, art: 'art.webp' });
  });

  it('dressed in another look lets go of all the last one set', () => {
    const portrait = createTokenPortrait(document.body.createDiv(), { src: 'art.webp', alt: '', look: looks[3]![1] });
    expect(portrait.classList.contains('atlas-token-portrait--backed')).toBe(true);
    dressTokenPortrait(portrait, looks[2]![1], 'art.webp');
    expect(shape(portrait)).toEqual(shape(createTokenPortrait(document.body.createDiv(), { src: 'art.webp', alt: '', look: looks[2]![1] })));
    dressTokenPortrait(portrait, looks[1]![1], 'art.webp');
    expect(shape(portrait)).toEqual(shape(createTokenPortrait(document.body.createDiv(), { src: 'art.webp', alt: '', look: looks[1]![1] })));
  });

  it('drawn for a device sends what a portrait of Atlas\'s ring in the same colour sent, and no picture of the look', () => {
    const own = resolveShownLook({ look: { ring: 'ring_sun', background: { picture: 'bg.webp' }, art: { picture: 'art/whole.webp', scale: 1.4, x: 0, y: 0 }, over: 'top' }, ringColor: '#2563eb' }, null, 'atlas:iron', ringOf);
    const plain = resolveShownLook({ ringColor: '#2563eb' }, null, 'atlas:iron', ringOf);
    const tree = (look: PortraitLook): unknown => {
      const view = render(<div><TokenPortrait src="app://vault/art/goblin.webp" alt="" look={look} /></div>);
      const nodes = drawnTree(view.container, (image) => (image.getAttribute('src') === 'app://vault/art/goblin.webp' ? 'hash-goblin' : null)).nodes;
      view.unmount();
      return nodes;
    };
    expect(tree({ shown: own, pictureUrl })).toEqual(tree({ shown: plain, pictureUrl }));
    expect(JSON.stringify(tree({ shown: own, pictureUrl }))).not.toMatch(/sun|whole|bg\.webp/);
  });
});

describe('a portrait following its token\'s look', () => {
  it('in React wears the look of its library token and the next one when the library changes', () => {
    const vault = library([goblin({ ring: 'ring_sun' })]);
    stops.push(vault.stop);
    const view = render(<TokenLookPortrait src="art.webp" alt="" token={{ assetId: 'goblin', imagePath: 'art/goblin.webp', ringColor: '#aa0000' }} />);
    const portrait = (): HTMLElement => view.container.querySelector<HTMLElement>('.atlas-token-portrait')!;
    expect(portrait().style.getPropertyValue('--atlas-look-ring-image')).toBe('url("app://vault/atlas-vtt/rings/sun.webp")');
    expect(portrait().classList.contains('atlas-token-portrait--grey-ring')).toBe(true);

    act(() => vault.change([goblin({ ring: null })]));
    expect(portrait().classList.contains('atlas-token-portrait--unframed')).toBe(true);
    expect(portrait().querySelector('.atlas-token-ring')).toBeNull();
  });

  it('of a library token follows the library, never the record it was handed, which may be older', () => {
    const vault = library([goblin({ ring: 'ring_sun' })]);
    stops.push(vault.stop);
    const handed = goblin({ ring: 'ring_sun' });
    const view = render(<TokenLookPortrait src="art.webp" alt="" token={libraryTokenSubject(handed)} />);
    const portrait = (): HTMLElement => view.container.querySelector<HTMLElement>('.atlas-token-portrait')!;
    expect(portrait().style.getPropertyValue('--atlas-look-ring-image')).toContain('sun');
    act(() => vault.change([goblin({ ring: null })]));
    expect(portrait().querySelector('.atlas-token-ring')).toBeNull();
    act(() => vault.change([goblin({ ring: 'atlas:wood' })]));
    expect(portraitLookOf(libraryTokenSubject(goblin({ ring: 'atlas:oak' }))).shown.ring?.id).toBe('atlas:wood');
    // A record the library does not hold (yet) shows as it was handed.
    expect(portraitLookOf(libraryTokenSubject({ ...goblin({ ring: 'atlas:oak' }), id: 'not-in-the-index' })).shown.ring?.id).toBe('atlas:oak');
  });

  it('built with the DOM is dressed anew when its look changes, and no more once stopped', () => {
    const vault = library([goblin({ ring: 'ring_sun' })]);
    stops.push(vault.stop);
    const token = { assetId: 'goblin', imagePath: 'art/goblin.webp' };
    const { portrait, stop } = createFollowedTokenPortrait(document.body.createDiv(), token, { src: 'art.webp', alt: '' });
    expect(portrait.style.getPropertyValue('--atlas-look-ring-image')).toBe('url("app://vault/atlas-vtt/rings/sun.webp")');
    vault.change([goblin({ ring: 'atlas:oak' })]);
    expect(portrait.style.getPropertyValue('--atlas-look-ring-image')).toMatch(/^url\("/);
    expect(portrait.style.getPropertyValue('--atlas-look-ring-image')).not.toContain('sun');
    stop();
    vault.change([goblin({ ring: null })]);
    expect(portrait.classList.contains('atlas-token-portrait--unframed')).toBe(false);
    // A token another library token shows is left alone by a change of this one
    expect(portraitLookOf({ imagePath: 'art/troll.webp' }).shown.ring?.id).toBe('atlas:iron');
  });
});
