import React from 'react';
import { SettingRow } from './SettingRows';
import { ObsidianMenuDropdown } from '../ObsidianMenuDropdown';
import type { AtlasView } from '../../../atlas-view';
import { ruleModeOf, type MeasurementSettings } from '../../../grid/measurementFormat';
import { useSceneMeasurement } from './useSceneMeasurement';
import { t } from '../../../i18n';

/** Why a row about distances sets nothing on a scene that measures in range bands; undefined where it measures in distances. */
export function needsDistance({ mode }: Pick<MeasurementSettings, 'mode'>): string | undefined {
  return mode === 'abstract' ? t('grid.needsDistance', { setting: t('csm.grid.mode'), value: t('csm.grid.metric') }) : undefined;
}

/**
 * Whether this scene's ruler names range bands, as the rules it plays by do, or measures in
 * distances of its own: a region map in a game of range bands. Rules that measure in distances
 * have no bands to choose, so there the row is not offered.
 */
export function SceneRulerRow({ view }: { view: AtlasView | null }): React.ReactElement | null {
  const scene = useSceneMeasurement(view);
  const labelId = React.useId();
  if (!view || !scene || ruleModeOf(scene.measurement) !== 'abstract') return null;
  const store = view.atlasStore;

  const choose = (value: string): void => {
    const grid = store.getState().grid;
    if (!grid || value === scene.measurement.mode) return;
    const { measurementModeOverride: _previous, ...rest } = grid;
    store.getState().setGrid(value === 'metric' ? { ...rest, measurementModeOverride: 'metric' } : rest);
  };

  return (
    <SettingRow label={t('csm.grid.mode')} labelId={labelId} hint={t('grid.unitOfScene')}>
      <ObsidianMenuDropdown
        className="atlas-setting-dropdown"
        labelledBy={labelId}
        value={scene.measurement.mode}
        options={{
          // Without bands the ruler counts squares ("6 sq").
          abstract: scene.measurement.rangeBands.length > 0 ? t('csm.grid.abstract') : t('grid.rulerSquares'),
          metric: t('csm.grid.metric'),
        }}
        onChange={choose}
      />
    </SettingRow>
  );
}
