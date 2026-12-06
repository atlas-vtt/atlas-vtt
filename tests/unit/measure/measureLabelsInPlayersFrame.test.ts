// @vitest-environment jsdom
import { Container } from 'pixi.js';
import { afterEach, describe, expect, it } from 'vitest';
import { measuresPicture } from '../../../src/app/pixi/picture/viewPictureParts';
import { labelScale } from '../../../src/app/pixi/utils/measureLabelLayout';
import { measureScene, type MeasureScene } from '../../helpers/measureScene';
import { picturesOf, playersFrame } from '../../helpers/pictures';
import { FRAME } from '../../mocks/playerFrameSource';

let current: MeasureScene | undefined;
afterEach(() => {
  current?.destroy();
  current = undefined;
});

function zoomTo(s: MeasureScene, zoom: number): void {
  s.viewport.scale.set(zoom);
  s.viewport.emit('zoomed', { viewport: s.viewport, type: 'wheel' });
}

/** Where and how large `label` stands while the player window's frame, through a camera at zoom 0.5, renders, and after. */
function inPlayersFrame(s: MeasureScene, label: Container): { during: number[]; after: number } {
  const pictures = picturesOf({ measures: measuresPicture(s.measure, () => undefined) });
  const during = pictures.capture(playersFrame({ ...FRAME, scale: 0.5 }), () => [label.scale.x, label.x, label.y]);
  return { during, after: label.scale.x };
}

/** The distance label of the first kept measurement. */
function keptDistance(s: MeasureScene): Container {
  const labels = s.parts()[3];
  if (!(labels instanceof Container) || !labels.children[0]) throw new Error('Expected a kept measurement\'s labels');
  return labels.children[0];
}

describe('measurement labels in the player window', () => {
  it('stand at the size and place the players\' own zoom gives a kept area\'s label, whatever the GM\'s zoom, and are the GM\'s again after', () => {
    const s = (current = measureScene());
    s.store.getState().addMeasure({ shape: 'circle', points: [{ x: 105, y: 105 }, { x: 385, y: 105 }] });
    const label = keptDistance(s);
    const seen = [1, 3].map((zoom) => {
      zoomTo(s, zoom);
      const gm = label.scale.x;
      return { gm, ...inPlayersFrame(s, label) };
    });
    expect(seen[0]!.during).toEqual(seen[1]!.during);
    expect(seen[0]!.during[0]).toBe(labelScale(70, 0.5));
    expect(seen.map(({ after }) => after)).toEqual([labelScale(70, 1), labelScale(70, 3)]);
    expect(seen.map(({ gm }) => gm)).toEqual([labelScale(70, 1), labelScale(70, 3)]);
  });

  it('size a ruler\'s distance and each leg\'s length for the players\' zoom too', () => {
    const s = (current = measureScene());
    s.store.getState().setActiveTool('measure');
    s.pointer('pointerdown', 105, 105);
    s.pointer('pointermove', 385, 105);
    s.key(' ');
    s.pointer('pointermove', 385, 385);
    const views = s.liveLabels().map(({ view }) => view);
    expect(views).toHaveLength(3);
    const sizes = [1, 3].map((zoom) => {
      zoomTo(s, zoom);
      const pictures = picturesOf({ measures: measuresPicture(s.measure, () => undefined) });
      return pictures.capture(playersFrame({ ...FRAME, scale: 0.5 }), () => views.map((view) => view.scale.x));
    });
    expect(sizes[0]).toEqual(sizes[1]);
    expect(sizes[0]![0]).toBe(labelScale(70, 0.5));
    expect(sizes[0]![2]).toBeCloseTo(labelScale(70, 0.5) * 0.8);
  });
});
