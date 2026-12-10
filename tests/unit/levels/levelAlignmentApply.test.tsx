// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AlignmentResult } from '../../../src/app/pixi/gridAlignmentMath';
import type { AtlasView } from '../../../src/app/atlas-view';
import type { AtlasUIContextValue } from '../../../src/app/react/root/AtlasUIContext';
import type { SceneLevel } from '../../../src/app/types/sceneLevelTypes';
import type { GridState } from '../../../src/app/types/gridTypes';
import { NO_STRETCH } from '../../../src/app/grid/mapStretch';
import { alignmentPlacement } from '../../../src/app/levels/levelAlignment';
import { bareMapView, type BareMapView } from '../../helpers/bareMapView';

const detectGridOfMap = vi.hoisted(() => vi.fn<() => Promise<{ result: AlignmentResult | null; hits: null }>>());
vi.mock('../../../src/app/pixi/spectralEngine/spectralEngineService', () => ({ detectGridOfMap }));

import { GridAlignmentOverlay } from '../../../src/app/react/components/GridAlignmentOverlay';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';

const LEVELS: SceneLevel[] = [
  { id: 'ground', name: 'Ground', elevation: { bottom: 0, top: 10 }, background: 'ground.webp' },
  { id: 'upper', name: 'Upper', elevation: { bottom: 10, top: 20 }, background: 'upper.webp' },
];
const GRID: GridState = { enabled: true, visible: true, type: 'square', size: 50, offsetX: 10, offsetY: 20, opacity: 0.5 };
/** The upper floor was positioned before: it has an alignment of its own. */
const UPPER_ALIGNMENT = { offset: { x: 0, y: 0 }, scale: 1, stretch: NO_STRETCH };
/** The grid the panel found on the upper floor's image, drawn on its own: cells of 40 px. */
const FOUND: AlignmentResult = { gridType: 'square', cellSize: 40, offsetX: 5, offsetY: 7, confidence: 0.9 };

const views: BareMapView[] = [];
afterEach(() => {
  cleanup();
  views.splice(0).forEach((view) => view.destroy());
  vi.restoreAllMocks();
});

/** The alignment panel over a two-floor scene as Atlas renders it, the GM on the upper floor. */
async function alignUpperFloor(): Promise<BareMapView & { close: () => void }> {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const map = await bareMapView({
    grid: { size: GRID.size, offsetX: GRID.offsetX, offsetY: GRID.offsetY, enabled: true, color: 0xffffff },
    state: { grid: GRID, levels: LEVELS, viewedLevel: 'upper', background: 'ground.webp', levelAlignments: { upper: UPPER_ALIGNMENT } },
  });
  views.push(map);
  const view = { atlasStore: map.store, renderer: map.renderer } as unknown as AtlasView;
  const { unmount } = render(
    <AtlasUIContext.Provider value={{ view } as AtlasUIContextValue}>
      <GridAlignmentOverlay onClose={() => undefined} />
    </AtlasUIContext.Provider>,
  );
  return { ...map, close: unmount };
}

describe('applying an alignment on a floor with its own alignment', () => {
  it('fits the floor to the scene\'s grid and draws that grid again, not the preview', async () => {
    detectGridOfMap.mockResolvedValue({ result: FOUND, hits: null });
    const { store, renderer, close } = await alignUpperFloor();
    const grid = renderer.getGridSystem()!;

    fireEvent.click(screen.getByText('Auto detect'));
    await waitFor(() => expect(grid.getOptions()).toMatchObject({ size: 40, isAligning: true }));
    fireEvent.click(screen.getByText('Apply'));

    expect(store.getState().grid).toEqual(GRID);
    expect(store.getState().levelAlignments?.upper?.scale).toBeCloseTo(50 / 40, 6);
    expect(grid.getOptions()).toMatchObject({ type: 'square', size: 50, offsetX: 10, offsetY: 20, isAligning: false });
    close();
    expect(renderer.getMapImage()?.mapStretch).toEqual(alignmentPlacement(store.getState().levelAlignments!.upper!));
  });
});
