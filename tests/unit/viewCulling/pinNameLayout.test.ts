import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { pinNameBoxes } from '../../../src/app/pixi/pinNameLayout';
import type { PinNameLabel } from '../../../src/app/pixi/pinNameLabel';
import { pinGroupScale } from '../../../src/app/pixi/pinSizing';
import { MarkPoints } from '../../../src/app/pixi/viewCulling/MarkPoints';
import { ViewCuller } from '../../../src/app/pixi/viewCulling/ViewCuller';
import { uncoveredLabels, type Box, type LabelBox } from '../../../src/app/utils/labelDeclutter';
import { random } from '../../helpers/hashCorpus';

/** The layout before the box index: every label tested against every marker and every label shown before it. */
function everyAgainstEvery(labels: readonly LabelBox[], markers: readonly LabelBox[]): string[] {
  const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const shown: LabelBox[] = [];
  for (const label of labels) {
    if (markers.some((marker) => marker.id !== label.id && overlaps(label, marker))) continue;
    if (shown.some((other) => overlaps(label, other))) continue;
    shown.push(label);
  }
  return shown.map(({ id }) => id);
}

/** A name `width` screen pixels wide and 14 tall under its badge, placed as `PinNameLabel.box` places one. */
function nameOf(width: number): PinNameLabel {
  return {
    box: (pinScale: number, zoom: number): Box => {
      const perScreenPixel = 1 / (pinScale * zoom);
      return { left: (-width / 2) * perScreenPixel, top: 20 + 3 * perScreenPixel, right: (width / 2) * perScreenPixel, bottom: 20 + 17 * perScreenPixel };
    },
  } as unknown as PinNameLabel;
}

const MAP = { width: 4000, height: 4000 };

/** `count` pins over the map, on a grid of 10 world pixels where `snapped` (so boxes meet edge to edge), with names `narrow` or wide. */
function pinSet(seed: number, count: number, narrow: boolean, snapped: boolean): { names: Map<string, PinNameLabel>; groups: Record<string, Container> } {
  const rand = random(seed);
  const names = new Map<string, PinNameLabel>();
  const groups: Record<string, Container> = {};
  for (let i = 0; i < count; i++) {
    const id = `p${i}`;
    const at = (side: number): number => (snapped ? Math.round((rand() * side) / 10) * 10 : rand() * side);
    const group = new Container();
    group.position.set(at(MAP.width), at(MAP.height));
    groups[id] = group;
    if (rand() < 0.9) names.set(id, nameOf(narrow ? 30 + rand() * 50 : 150 + rand() * 250));
  }
  return { names, groups };
}

/** The boxes `pinNameBoxes` lays out, read back from what it gives `uncoveredLabels`. */
function boxesOf(names: Map<string, PinNameLabel>, groups: Record<string, Container>, zoom: number): { labels: LabelBox[]; markers: LabelBox[] } {
  const scale = pinGroupScale(zoom, MAP);
  const markers = Object.entries(groups).map(([id, g]) => ({ id, left: g.x - 20 * scale, top: g.y - 20 * scale, right: g.x + 20 * scale, bottom: g.y + 20 * scale }));
  const labels = [...names].flatMap(([id, label]) => {
    const box = label.box(scale, zoom);
    const g = groups[id]!;
    return [{ id, left: g.x + (box.left - 3) * scale, top: g.y + (box.top - 3) * scale, right: g.x + (box.right + 3) * scale, bottom: g.y + (box.bottom + 3) * scale }];
  });
  return { labels, markers };
}

const ZOOMS = [0.15, 0.3, 0.6, 1, 2.5];

describe('pin names laid out through box indexes', () => {
  it('show exactly the names the every-against-every layout shows, over generated pin sets', () => {
    let hidden = 0;
    let shown = 0;
    for (let seed = 1; seed <= 48; seed++) {
      const count = [20, 150, 600][seed % 3]!;
      const { names, groups } = pinSet(seed, count, seed % 2 === 0, seed % 4 < 2);
      for (const zoom of ZOOMS) {
        const { labels, markers } = boxesOf(names, groups, zoom);
        const expected = everyAgainstEvery(labels, markers);
        expect([...uncoveredLabels(labels, markers)], `seed ${seed} at zoom ${zoom}`).toEqual(expected);
        hidden += labels.length - expected.length;
        shown += expected.length;
      }
    }
    expect(hidden).toBeGreaterThan(1000);
    expect(shown).toBeGreaterThan(1000);
  });

  it('show the same names whichever pins the view\'s culler leaves out', () => {
    for (let seed = 1; seed <= 24; seed++) {
      const { names, groups } = pinSet(seed, 300, seed % 2 === 0, seed % 4 < 2);
      const rand = random(seed + 1000);
      for (const zoom of ZOOMS) {
        const scale = pinGroupScale(zoom, MAP);
        for (const group of Object.values(groups)) group.renderable = true;
        const unculled = [...pinNameBoxes(names, groups, scale, zoom, MAP.width)];
        for (const group of Object.values(groups)) group.renderable = rand() < 0.3;
        expect([...pinNameBoxes(names, groups, scale, zoom, MAP.width)], `seed ${seed} at zoom ${zoom}`).toEqual(unculled);
      }
    }
  });

  it('show the name of a pin in view as without culling where a chain of names starts at a culled pin', () => {
    // Three pins in a row, A then B then C in the pins' order, each name 600 world px wide, centred under its badge.
    const HALF = 300;
    const pins = { A: { x: 2120, y: 300 }, B: { x: 1550, y: 300 }, C: { x: 1000, y: 300 } };
    const label = { box: () => ({ left: -HALF, top: 20, right: HALF, bottom: 40 }) } as unknown as PinNameLabel;
    const scene = (): { groups: Record<string, Container>; names: Map<string, PinNameLabel> } => {
      const groups: Record<string, Container> = {};
      const names = new Map<string, PinNameLabel>();
      for (const [id, { x, y }] of Object.entries(pins)) {
        const group = new Container();
        group.position.set(x, y);
        groups[id] = group;
        names.set(id, label);
      }
      return { groups, names };
    };
    const plain = scene();
    const withoutCulling = pinNameBoxes(plain.names, plain.groups, 1, 1, 10_000);

    const culled = scene();
    // The GM's camera: world 0..1000 by 0..600 at scale 1. A pin's reach: half its name, as `screenReach`.
    const culler = new ViewCuller(() => ({ camera: { minX: 0, minY: 0, maxX: 1000, maxY: 600 }, players: null }));
    const marks = new MarkPoints({
      cull: (id, isCulled) => { culled.groups[id]!.renderable = !isCulled; },
      reach: (zoomOut) => HALF * zoomOut,
    });
    for (const [id, point] of Object.entries(pins)) marks.set(id, point);
    marks.cullWith(culler);
    culler.refresh();
    expect(culled.groups.A!.renderable).toBe(false);
    expect(culled.groups.C!.renderable).toBe(true);
    // A's name hides B's, so C's shows: C's name spans world x 700..1300, on screen.
    expect([...withoutCulling]).toEqual(['A', 'C']);
    expect([...pinNameBoxes(culled.names, culled.groups, 1, 1, 10_000)]).toEqual(['A', 'C']);
  });
});
