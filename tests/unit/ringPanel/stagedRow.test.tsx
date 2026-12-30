// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { OverflowStage } from '../../../src/app/packages/components/asset-manager/token-creator/useOverflowStage';
import { useStagedRow } from '../../../src/app/packages/components/asset-manager/token-creator/useOverflowStage';
import type { TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';

const cards = (from: number): TokenPreview[] => Array.from({ length: 16 - from }, (_, i) => ({ id: `t${i + from}` }) as TokenPreview);
const stage: OverflowStage = { id: 't12', leaving: false, height: 200, row: '4:3' };

describe('the row of a card on the stage', () => {
  it.each([
    ['as it was lifted', 0, 4, 3],
    ['after the columns changed', 0, 3, 4],
    ['after a card before it went', 1, 4, 2],
  ])('is kept and has a key of its own: %s', (_, gone, columns, row) => {
    const { result } = renderHook(() => useStagedRow(stage, cards(gone), columns));
    expect(result.current.row).toBe(row);
    expect(result.current.getItemKey(row)).toBe('4:3');
    const keys = Array.from({ length: 6 }, (_, index) => result.current.getItemKey(index));
    expect(new Set(keys).size).toBe(keys.length);
    expect(result.current.rangeExtractor({ startIndex: 0, endIndex: 0, overscan: 0, count: 6 })).toEqual([0, row]);
  });
});
