// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { coverShape } from '../../../src/app/packages/components/asset-manager/utils/coverFormats';
import { coverShapes, useCoverShapes } from '../../../src/app/packages/components/asset-manager/hooks/useCoverShapes';

/** A picture that loads when the test says so, at the size it says. */
class Picture {
  static made: Picture[] = [];
  onload: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  src = '';
  constructor() { Picture.made.push(this); }
  load(width: number, height: number): void {
    this.naturalWidth = width;
    this.naturalHeight = height;
    this.onload?.();
  }
}

beforeEach(() => {
  Picture.made = [];
  vi.stubGlobal('Image', Picture);
});
afterEach(() => vi.unstubAllGlobals());

it('reads each cover\'s shape from its picture once, and redraws when one was read', () => {
  const { result, rerender } = renderHook(({ urls }) => useCoverShapes(urls), { initialProps: { urls: ['app://covers/a1.png', ''] } });
  expect(Picture.made.map((picture) => picture.src)).toEqual(['app://covers/a1.png']);
  const before = result.current;

  act(() => Picture.made[0]!.load(600, 900));
  expect(result.current).not.toBe(before);
  expect(coverShapes.get('app://covers/a1.png')).toEqual(coverShape(600, 900));

  rerender({ urls: ['app://covers/a1.png', 'app://covers/b2.png'] });
  expect(Picture.made.map((picture) => picture.src)).toEqual(['app://covers/a1.png', 'app://covers/b2.png']);
});

it('keeps no shape for a cover whose picture never loads', () => {
  renderHook(() => useCoverShapes(['app://covers/missing.png']));
  expect(coverShapes.get('app://covers/missing.png')).toBeUndefined();
});
