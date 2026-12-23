import type { KeptMeasure } from '../../../../src/app/measure/measureTypes';
import type { MarksMessage } from '../../../../src/app/online/protocol/index.ts';
import type { Measurements } from '../../../../src/app/pixi/measure/measurements';

/**
 * The marks that stand on the goblin of a cave (`hiddenLightTable`): the GM's aura around it, a cone kept from it, the
 * ruler being drawn from it and the rings of its ranges.
 */
const aura = { id: 'aura', kind: 'measure', shape: 'circle', points: [{ x: 1500, y: 1000 }, { x: 1700, y: 1000 }], follows: 'goblin', aura: 10 } as KeptMeasure;
const cone = { id: 'cone', kind: 'measure', shape: 'cone', points: [{ x: 1500, y: 1000 }, { x: 1700, y: 1000 }], origin: { tokenIds: ['goblin'], unseenAtStart: false } } as unknown as KeptMeasure;
export const ON_GOBLIN = {
  live: { shape: 'ruler', points: [{ x: 1500, y: 1000 }, { x: 1700, y: 1000 }], pressed: { x: 1500, y: 1000 } },
  kept: [aura, cone],
  ranges: { rings: { at: { x: 1500, y: 1000 }, tokenIds: ['goblin'], rings: [{ reach: 100, label: '30 ft', color: null }] }, check: null, hidden: false, loose: false },
} as unknown as Measurements;
export const ALL = { aura: 1, kept: 2, live: true, rings: 1 };
export const NONE = { aura: 0, kept: 0, live: false, rings: 0 };

/** What a marks message tells of them. */
export function toldOfGoblin(marks: MarksMessage | undefined): typeof ALL {
  const entry = marks?.measures[0];
  const kept = entry?.full?.kept ?? [];
  return { aura: kept.filter((area) => area.aura !== undefined).length, kept: kept.length, live: (entry?.full?.live ?? null) !== null, rings: entry?.ranges?.rings?.rings.length ?? 0 };
}
