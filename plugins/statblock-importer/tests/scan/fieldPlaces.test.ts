import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { Rect, ScanBox } from '../../src/scan/scanTypes';
import { fiveEValues } from '../../src/scanJob/fiveEValues';
import { regionsOf } from '../../src/scanJob/fieldRegions';
import { scanBoxOf, type CachedBox } from './scanLabFormat';

/** Where a scanned book's statblock boxes say each value was read (`fixtures/README.md` names their source). */

interface FixtureBox {
  readonly id: string;
  readonly box: CachedBox;
  readonly pageWords: readonly (readonly [string, number])[];
  readonly bookWords: readonly (readonly [string, number])[];
}

const boxes = JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'scanBoxes.json'), 'utf8')) as FixtureBox[];

function reading(id: string): { box: ScanBox; places: Readonly<Record<string, readonly Rect[]>>; fields: ReturnType<typeof readStatblock>['fields'] } {
  const found = boxes.find((each) => each.id === id);
  if (!found) throw new Error(`no fixture ${id}`);
  const box = scanBoxOf(found.box);
  const { places, fields } = readStatblock(box.parts, { pageWords: new Map(found.pageWords), bookWords: new Map(found.bookWords) });
  return { box, places, fields };
}

function one(places: Readonly<Record<string, readonly Rect[]>>, key: string): Rect {
  const [rect, ...more] = places[key] ?? [];
  if (!rect || more.length > 0) throw new Error(`${key} is not in one place: ${JSON.stringify(places[key])}`);
  return rect;
}

const inside = (rect: Rect, outer: Rect): boolean => rect.x0 >= outer.x0 && rect.y0 >= outer.y0 && rect.x1 <= outer.x1 && rect.y1 <= outer.y1;
const middle = (rect: Rect): number => (rect.y0 + rect.y1) / 2;

describe('where a statblock\'s values were read', () => {
  it.each(boxes.map((box) => box.id))('%s: every value in one band of its box, every place in the band it was read in', (id) => {
    const { box, places, fields } = reading(id);
    for (const [key, rects] of Object.entries(places)) {
      expect(rects.length, key).toBeGreaterThan(0);
      for (const rect of rects) expect(box.parts.some((part) => inside(rect, part.rect)), key).toBe(true);
    }
    for (const key of ['name', 'ac', 'hp', 'speed', 'stats', 'cr']) expect(Object.keys(places), `${id} ${key}`).toContain(key);
    expect(Object.keys(fields)).toEqual(expect.arrayContaining(['name', 'ac', 'hp', 'speed', 'stats', 'cr']));
  });

  it('puts the head\'s values top to bottom, the armour class left of the initiative on its line', () => {
    const { places } = reading('adult-red-dragon');
    const order = ['name', 'size', 'ac', 'hp', 'speed', 'stats', 'senses', 'cr'].map((key) => middle(one(places, key)));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const [ac, initiative] = [one(places, 'ac'), one(places, 'initiative')];
    expect(ac.x1).toBeLessThanOrEqual(initiative.x0);
    expect(Math.abs(middle(ac) - middle(initiative))).toBeLessThan(ac.y1 - ac.y0);
    expect(one(places, 'size')).toEqual(one(places, 'type'));
  });

  it('tells each score of the table apart: three to a row, left to right, the second row below the first', () => {
    const { places } = reading('adult-red-dragon');
    const scores = [0, 1, 2, 3, 4, 5].map((index) => one(places, `stats.${index}`));
    for (const [first, second, third] of [scores.slice(0, 3), scores.slice(3)]) {
      expect(first && second && third && first.x1 <= second.x0 && second.x1 <= third.x0).toBe(true);
    }
    const [strength, , , intelligence] = scores;
    expect(strength && intelligence && intelligence.y0 >= middle(strength)).toBe(true);
    for (const score of scores) expect(inside(score, one(places, 'stats'))).toBe(true);
  });

  it('keeps in page points only the places of values the statblock holds, on whole points around them', () => {
    const { box, places, fields } = reading('axe-beak');
    const values = fiveEValues(fields);
    const regions = regionsOf(places, box.scale, values) ?? {};
    expect(Object.keys(regions).every((key) => values[key.split('.')[0] ?? ''] !== undefined)).toBe(true);
    const [ac] = regions.ac ?? [];
    const raster = one(places, 'ac');
    expect(ac).toEqual([Math.floor(raster.x0 / box.scale), Math.floor(raster.y0 / box.scale), Math.ceil(raster.x1 / box.scale), Math.ceil(raster.y1 / box.scale)]);
    expect(regionsOf(undefined, box.scale, values)).toBeUndefined();
  });
});
