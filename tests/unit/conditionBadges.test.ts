// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sprite } from 'pixi.js';
import { CONDITION_BADGE_REACH } from '../../src/app/pixi/token-renderer/conditionArc';
import { createConditionBadge } from '../../src/app/pixi/token-renderer/ConditionBadge';
import { ConditionBadgeRing, type ActiveCondition } from '../../src/app/pixi/token-renderer/ConditionBadgeRing';
import { resolveActiveConditions } from '../../src/app/utils/activeConditions';
import { getTokenRingCenterRadius } from '../../src/app/pixi/token-renderer/tokenRingMetrics';
import { computeTokenPixelSize, computeTokenStrokeWidth, RESIZE_HANDLE_SIZE, tokenHandlePlace, tokenUIScale } from '../../src/app/pixi/token-renderer/tokenSizing';
import * as glyphTexture from '../../src/app/pixi/token-renderer/conditionGlyphTexture';
import { conditionGlyph, isLightBadgeColor } from '../../src/app/utils/conditionGlyph';
import type { ConditionDefinition } from '../../src/app/types/collectionSettingsTypes';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

let restoreGraphics: (() => void) | undefined;

afterEach(() => {
  restoreGraphics?.();
  restoreGraphics = undefined;
  vi.restoreAllMocks();
});

const definitions: ConditionDefinition[] = [
  { id: 'restrained', name: 'Restrained', color: '#c0392b' },
  { id: 'poisoned', name: 'Poisoned', color: '#27ae60', icon: 'poison' },
  { id: 'blessed', name: '  ', color: 'not-a-colour' },
];

function conditions(count: number): ActiveCondition[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `c${index}`, name: `Condition ${index}`, color: 0x3366cc, glyph: { kind: 'icon', icon: 'star' },
  }));
}

/** Ring radius of a token `sizeInCells` wide on a 70px grid, as the token UI computes it. */
function ringRadius(sizeInCells: number): number {
  return getTokenRingCenterRadius(computeTokenPixelSize(70, sizeInCells), computeTokenStrokeWidth(70));
}

describe('condition glyphs', () => {
  it('uses the icon when it is part of the set and the initial otherwise', () => {
    expect(conditionGlyph({ name: 'Poisoned', icon: 'poison' })).toEqual({ kind: 'icon', icon: 'poison' });
    expect(conditionGlyph({ name: ' restrained' })).toEqual({ kind: 'text', text: 'R' });
    expect(conditionGlyph({ name: 'Old', icon: 'removed-icon' as 'poison' })).toEqual({ kind: 'text', text: 'O' });
    expect(conditionGlyph({ name: '' })).toEqual({ kind: 'text', text: '?' });
  });

  it('asks for a dark glyph only on light badge colours', () => {
    expect(isLightBadgeColor(0xffe066)).toBe(true);
    expect(isLightBadgeColor(0xffffff)).toBe(true);
    expect(isLightBadgeColor(0xc0392b)).toBe(false);
    expect(isLightBadgeColor(0x2c3e50)).toBe(false);
  });
});

describe('resolveActiveConditions', () => {
  it('keeps the token order and skips conditions the collection no longer defines', () => {
    const active = resolveActiveConditions({ conditions: ['poisoned', 'deleted', 'restrained', 'blessed'] }, definitions);
    expect(active.map((condition) => condition.id)).toEqual(['poisoned', 'restrained', 'blessed']);
    expect(active[0]).toMatchObject({ color: 0x27ae60, glyph: { kind: 'icon', icon: 'poison' } });
    expect(active[0]).not.toHaveProperty('value');
    expect(active[2]).toMatchObject({ name: 'Unnamed condition', color: 0x808080 });
  });

  it('gives valued conditions their number, 1 when none was set', () => {
    const frightened: ConditionDefinition = { id: 'frightened', name: 'Frightened', color: '#6d28d9', valued: true };
    const sickened: ConditionDefinition = { id: 'sickened', name: 'Sickened', color: '#65a30d', valued: true };
    const active = resolveActiveConditions(
      { conditions: ['frightened', 'sickened'], conditionValues: { frightened: 2 } },
      [frightened, sickened],
    );
    expect(active.map(({ name, value }) => ({ name, value }))).toEqual([
      { name: 'Frightened 2', value: 2 },
      { name: 'Sickened 1', value: 1 },
    ]);
  });
});

describe('ConditionBadgeRing', () => {
  /** The badges of `count` conditions on a token `size` cells wide, from the token's middle, in stacking order. */
  function placesOf(count: number, size = 1): { x: number; y: number }[] {
    const ring = new ConditionBadgeRing();
    ring.update(conditions(count), ringRadius(size), tokenUIScale(computeTokenPixelSize(70, size)), false);
    const places = ring.container.children.map(({ position: { x, y } }) => ({ x, y }));
    ring.destroy();
    return places;
  }
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

  it('has the handles stand clear of every badge, on any token at any zoom, and no further out than without conditions where there is room', () => {
    restoreGraphics = stubJsdomGraphics();
    for (const size of [0.75, 1, 1.5, 3]) {
      const pixels = computeTokenPixelSize(70, size);
      const reach = CONDITION_BADGE_REACH * tokenUIScale(pixels);
      for (const count of [0, 1, 2, 3, 5]) {
        const places = placesOf(count, size);
        for (let zoom = 0.2; zoom < 5; zoom += 0.05) {
          const { radius, scale } = tokenHandlePlace(pixels, ringRadius(size), zoom, count);
          const bare = tokenHandlePlace(pixels, ringRadius(size), zoom, 0).radius;
          const gap = Math.min(Infinity, ...places.flatMap((place) => [{ x: 0, y: -radius }, { x: -radius, y: 0 }].map((handle) => apart(place, handle)))) - reach - (RESIZE_HANDLE_SIZE / 2) * scale;
          expect(gap).toBeGreaterThan(0);
          expect(radius).toBeGreaterThanOrEqual(bare);
          if (radius > bare) expect(gap).toBeLessThan(tokenUIScale(pixels));
        }
      }
    }
  });

  it('lays them on the ring, about the middle of the upper left quarter, seen to go round it and one a little over the other', () => {
    restoreGraphics = stubJsdomGraphics();
    for (const size of [1, 1.5, 3]) {
      const reach = CONDITION_BADGE_REACH * tokenUIScale(computeTokenPixelSize(70, size));
      for (const count of [1, 2, 3]) {
        const places = placesOf(count, size);
        const angles = places.map(({ x, y }) => Math.atan2(y, x));
        expect(places).toHaveLength(count);
        expect(angles.reduce((sum, angle) => sum + angle, 0) / count).toBeCloseTo(-0.75 * Math.PI);
        for (const place of places) expect(apart(place, { x: 0, y: 0 })).toBeCloseTo(ringRadius(size));
        places.slice(1).forEach((place, i) => {
          // Fewer than twenty degrees from one to the next read as a straight row
          expect(((angles[i]! - angles[i + 1]!) * 180) / Math.PI).toBeGreaterThan(20);
          expect(apart(place, places[i]!)).toBeGreaterThan(1.5 * reach);
          expect(apart(place, places[i]!)).toBeLessThan(2 * reach);
        });
      }
    }
  });

  it('shows three badges at most, on a token of any size: from the fourth condition on the last one counts the rest', () => {
    restoreGraphics = stubJsdomGraphics();
    const glyphs = vi.spyOn(glyphTexture, 'getConditionGlyphTexture');
    for (const size of [1, 2]) {
      expect(placesOf(3, size)).toHaveLength(3);
      glyphs.mockClear();
      expect(placesOf(5, size)).toHaveLength(3);
      expect(glyphs.mock.calls.map(([glyph]) => glyph.kind === 'text' ? glyph.text : glyph.icon)).toEqual(['star', 'star', '+3']);
    }
  });

  it('lays each badge over the one before it, also one that was there first', () => {
    restoreGraphics = stubJsdomGraphics();
    const ring = new ConditionBadgeRing();
    try {
      const [first, second] = conditions(2);
      ring.update([second!], ringRadius(1), 1, false);
      const stayed = ring.container.children[0];
      ring.update([first!, second!], ringRadius(1), 1, false);
      expect(ring.container.children[1]).toBe(stayed);
    } finally {
      ring.destroy();
    }
  });

  it('keeps existing badges when a condition is added and hides the ring without conditions', () => {
    restoreGraphics = stubJsdomGraphics();
    const ring = new ConditionBadgeRing();
    try {
      ring.update(conditions(1), ringRadius(1), 1, false);
      const first = ring.container.children[0];
      ring.update(conditions(2), ringRadius(1), 1, false);
      expect(ring.container.children[0]).toBe(first);
      expect(first?.children.some((child) => child instanceof Sprite)).toBe(true);
      ring.update([], ringRadius(1), 1, false);
      expect(ring.container.visible).toBe(false);
      expect(ring.container.children).toHaveLength(0);
    } finally {
      ring.destroy();
    }
  });
});

describe('the count of a condition far out', () => {
  it('is a dot where its number could not be read, and the number again nearer', () => {
    restoreGraphics = stubJsdomGraphics();
    const ring = new ConditionBadgeRing();
    const shown = (): string[] => ring.container.children[0]!.getChildByLabel('valuePip')!.children.filter(({ label, visible }) => visible && label.startsWith('pip')).map(({ label }) => label);
    try {
      ring.update([{ ...conditions(1)[0]!, value: 2 }], ringRadius(1), 1, false);
      ring.setPixels(1);
      expect(shown()).toEqual(['pipDigit']);
      ring.setPixels(0.5);
      expect(shown()).toEqual(['pipDot']);
      // A badge that comes far out is a dot from the start
      ring.update([{ ...conditions(1)[0]!, id: 'other', value: 3 }], ringRadius(1), 1, false);
      expect(shown()).toEqual(['pipDot']);
      ring.setPixels(2);
      expect(shown()).toEqual(['pipDigit']);
    } finally { ring.destroy(); }
  });
});

describe('valued condition badges', () => {
  it('adds a number pip only to valued badges', () => {
    restoreGraphics = stubJsdomGraphics();
    const glyph = { kind: 'text', text: 'F' } as const;
    const plain = createConditionBadge({ color: 0x6d28d9, glyph });
    const valued = createConditionBadge({ color: 0x6d28d9, glyph, value: 2 });
    expect(valued.children.length).toBe(plain.children.length + 1);
  });
});
