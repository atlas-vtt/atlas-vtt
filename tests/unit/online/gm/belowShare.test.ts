import { describe, expect, it } from 'vitest';
import type { BelowMessage, GmMessage } from '../../../../src/app/online/protocol/index.ts';
import type { BelowPictureRequest } from '../../../../src/app/online/gm/below/belowPicture.ts';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import type { SeatSource } from '../../../../src/app/online/gm/seatSource.ts';
import type { FogOperation } from '../../../../src/app/types/fogTypes';
import type { LightSource } from '../../../../src/app/types/lightingTypes';
import type { LevelSurface, SceneLevel } from '../../../../src/app/types/sceneLevelTypes';
import type { TokenEntity } from '../../../../src/app/types';
import type { WallSegment } from '../../../../src/app/types/wallTypes';
import { PLAYER_SETTINGS } from './gmLighting.ts';
import { LateCanvas, lateTab } from './hiddenLightTable.ts';
import type { PlayerPage } from './playerPages.ts';
import { sceneState, shareHarness, token, type ShareHarness } from './shareHarness.ts';
import { lookRig, ownRing, RINGS } from './lookRig.ts';
import { sha256Hex } from '../../../../src/app/online/gm/assetServe.ts';
import type { AssetStoring } from '../../../../src/app/online/gm/assets/assetUses.ts';
import { fakeStoring, storedRef } from './fakeStoring.ts';

/**
 * A gallery over a hall: the gallery's floor is open on x 1000 to 1400, y 500 to 900. What the opening shows of the
 * hall is all players on the gallery may ever be told of it.
 */
const ANA = 'a'.repeat(20);
const BEN = 'b'.repeat(20);
const OWNERS: Record<string, string> = { ana: ANA, ben: BEN };
const SIDE = 2000;

/** A PNG's header, which is all that is read of a map to know its size. */
function pngOf(width: number, height: number, mark: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  bytes[33] = mark;
  return bytes;
}
/** A gallery's map half as large as the hall's: past its edge all of the hall lies open. */
const SMALL = 1000;
const RAT_RING = new Uint8Array([8, 1, 8]);
const GHOST_RING = new Uint8Array([8, 2, 8]);
const IMAGES = new Map([
  ['maps/gallery.png', pngOf(SIDE, SIDE, 1)], ['maps/landing.png', pngOf(SMALL, SMALL, 3)], ['maps/secret hall.png', pngOf(SIDE, SIDE, 2)], ['art/a.webp', new Uint8Array([4, 5, 6])],
  [`${RINGS}/Rat tails.webp`, RAT_RING], [`${RINGS}/Ghost chains.webp`, GHOST_RING], [`${RINGS}/Dweller claws.webp`, new Uint8Array([8, 3, 8])],
]);
const LEVELS: SceneLevel[] = [
  { id: 'lvl-hall', name: 'The Secret Hall', elevation: { bottom: 0, top: 10 }, background: 'maps/secret hall.png' },
  { id: 'lvl-gallery', name: 'The Gallery', elevation: { bottom: 10, top: 20 }, background: 'maps/gallery.png' },
];
const EYES = { enabled: true, senses: [] };
const who = (id: string, name: string, x: number, y: number, level: string, changes: Partial<TokenEntity> = {}): TokenEntity => ({ ...token(id, { x, y }), kind: 'character', name, imagePath: 'art/a.webp', level, ...changes } as TokenEntity);
const wall = (id: string, x1: number, y1: number, x2: number, y2: number, level: string): WallSegment => ({ id, kind: 'wall', type: 'solid', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, levels: [level] } as WallSegment);
const lamp = (id: string, x: number, y: number, dim: number): LightSource => ({ id, kind: 'light', x, y, emission: { bright: dim / 2, dim, color: '#ffffff', intensity: 1, animation: 'none' }, levels: ['lvl-hall'] } as LightSource);
const fogged = (id: string, x: number, y: number, side: number, level: string): FogOperation => ({ id, kind: 'fog', timestamp: 1, isErasing: false, type: 'rectangle', x, y, width: side, height: side, level } as FogOperation);
const OPENING: LevelSurface = { id: 'o', kind: 'level-surface', level: 'lvl-gallery', open: true, polygon: [{ x: 1000, y: 500 }, { x: 1400, y: 500 }, { x: 1400, y: 900 }, { x: 1000, y: 900 }] };

function gallery(changes: Partial<{ tokens: TokenEntity[]; fog: FogOperation[]; lit: boolean; surfaces: LevelSurface[]; levels: SceneLevel[] }> = {}): SceneState {
  const byId = <T extends { id: string }>(list: T[]): Record<string, T> => Object.fromEntries(list.map((one) => [one.id, one]));
  const base = sceneState({ background: 'maps/secret hall.png', levels: changes.levels ?? LEVELS, viewedLevel: 'lvl-gallery', lighting: { enabled: changes.lit ?? true, ambient: 0 } });
  return { ...base, objects: {
    ...base.objects,
    tokens: byId(changes.tokens ?? [
      who('ana', 'Ana', 700, 700, 'lvl-gallery', { vision: EYES, side: 'players' }), who('ben', 'Ben', 1700, 700, 'lvl-gallery', { vision: EYES, side: 'players' }),
      who('rat', 'Rat', 1100, 700, 'lvl-hall'), who('lurker', 'Lurker', 300, 300, 'lvl-hall'), who('ghost', 'Ghost', 1200, 700, 'lvl-hall', { isHidden: true }), who('dark', 'Dweller', 1350, 850, 'lvl-hall'),
    ]),
    // The screen on the gallery stands between Ben and the opening; the hall's own wall keeps the lamp from its right side.
    walls: byId([wall('screen', 1500, 0, 1500, 2000, 'lvl-gallery'), wall('pillar', 1250, 0, 1250, 2000, 'lvl-hall'), wall('far', 100, 1800, 400, 1800, 'lvl-hall')]),
    lights: byId([lamp('lamp', 1100, 600, 30), lamp('elsewhere', 200, 1700, 10)]),
    fog: byId(changes.fog ?? []), levelSurfaces: byId(changes.surfaces ?? [OPENING]),
  } } as SceneState;
}

interface Table extends ShareHarness { readonly drawn: BelowPictureRequest[] }

async function started(state: SceneState, sharedVision = false, late?: LateCanvas, stored?: AssetStoring): Promise<Table> {
  const seats: SeatSource = { onlinePlayers: () => [ANA, BEN], ownerOf: (id) => OWNERS[id], claimOf: (_map, id) => (OWNERS[id] === undefined ? null : 'taken') };
  const table = Object.assign(shareHarness(state, IMAGES, seats, undefined, stored), { drawn: [] as BelowPictureRequest[] });
  table.settings = { ...PLAYER_SETTINGS, sharedVision };
  table.pages.join(ANA, BEN);
  table.presented = 'lvl-gallery';
  table.drawn = [];
  table.belowPictures = {
    levelArt: (background) => Promise.resolve(background === 'maps/landing.png' ? { width: SMALL, height: SMALL, alpha: null } : { width: SIDE, height: SIDE, alpha: null }),
    draw: (request) => (table.drawn.push(request), Promise.resolve({ openings: new Uint8Array([1, table.drawn.length]), picture: { bytes: new Uint8Array([2, table.drawn.length]), mime: 'image/webp' } })),
  };
  if (late !== undefined) table.gmTab = lateTab(table, { width: SIDE, height: SIDE }, late);
  table.share.start();
  await table.set(state);
  for (let i = 0; i < 6; i++) await table.advance(500);
  return table;
}

const last = <T extends BelowMessage['t']>(page: PlayerPage, kind: T): Extract<GmMessage, { t: T }> | undefined => page.last(kind) as Extract<GmMessage, { t: T }> | undefined;
/** Where the tokens stand a player is shown below. */
const seen = (page: PlayerPage): string[] => {
  const floor = last(page, 'below-sight')?.floors[0];
  return (floor?.seen ?? []).map(({ id }) => floor?.tokens.find((at) => at.id === id)).map((at) => `${at?.x},${at?.y}`).sort();
};
const said = (page: PlayerPage): string => JSON.stringify(page.inbox);

describe('what players on an open floor are told of the one below', () => {
  it('is the picture of the openings, and what stands and shines there', async () => {
    const table = await started(gallery());
    const ana = table.pages.of(ANA);
    const view = last(ana, 'below')?.view;
    expect(view).toMatchObject({ world: { width: SIDE, height: SIDE }, floors: [{ width: SIDE, height: SIDE }] });
    // The openings' box and nothing more: texels of one world pixel
    expect(view?.box).toEqual({ x: 1001, y: 501, columns: 398, rows: 398 });
    expect(table.drawn).toHaveLength(1);
    expect(seen(ana)).toEqual(['1100,700']);
    const [ground, floor] = [last(ana, 'below-ground')!.floors[0]!, last(ana, 'below-sight')!.floors[0]!];
    expect(ground.walls.map(({ p }) => p)).toEqual([[1250, 0, 1250, 2000]]);
    expect(floor.lights.map(({ x, y }) => [x, y])).toEqual([[1100, 600]]);
  });

  it('never holds what lies elsewhere on that floor, what is hidden or dark there, or what the GM calls it', async () => {
    const table = await started(gallery({ fog: [fogged('near', 1000, 850, 100, 'lvl-hall'), fogged('away', 0, 0, 100, 'lvl-hall')] }));
    for (const page of [table.pages.of(ANA), table.pages.of(BEN)]) {
      for (const secret of ['Secret', 'Lurker', 'Ghost', 'Dweller', 'lvl-', '"x":300', '"x":1200,', '"x":1350', '1700', 'maps/']) expect(said(page).replaceAll('"x":1700', '')).not.toContain(secret);
      const ground = last(page, 'below-ground')!.floors[0]!;
      expect(ground.fog?.map((operation) => 'x' in operation && operation.x)).toEqual([1000]);
    }
  });

  it('shows the look a token down there wears, its ring once and by reference, and nothing of a hidden or dark one\'s', async () => {
    const rig = lookRig();
    try {
      for (const [id, file] of [['rat-ring', 'Rat tails.webp'], ['ghost-ring', 'Ghost chains.webp'], ['dweller-ring', 'Dweller claws.webp']] as const) rig.rings.set(id, ownRing(id, file));
      const base = gallery();
      const worn = (id: string, ring: string): TokenEntity => ({ ...base.objects.tokens[id]!, look: { ring }, ringColor: '#336699' });
      const table = await started({ ...base, objects: { ...base.objects, tokens: { ...base.objects.tokens, rat: worn('rat', 'rat-ring'), ghost: worn('ghost', 'ghost-ring'), dark: worn('dark', 'dweller-ring') } } });
      const sight = last(table.pages.of(ANA), 'below-sight');
      const rat = sight?.floors[0]?.seen[0];
      expect(rat?.ring).toBe('#336699');
      const look = sight?.looks?.[rat?.look ?? ''];
      expect(sight?.rings?.[look?.ring ?? '']?.picture).toEqual(await storedRef(RAT_RING, 'image/webp'));
      expect(Object.keys(sight?.looks ?? {})).toHaveLength(1);
      const told = said(table.pages.of(ANA)) + said(table.pages.of(BEN));
      for (const secret of [RINGS, 'Ghost chains', 'Dweller', 'ring-', await sha256Hex(GHOST_RING)]) expect(told).not.toContain(secret);
    } finally {
      rig.uninstall();
    }
  });

  it('tells nothing of a light a hidden token carries down there, nor of the walls that cut it', async () => {
    const state = gallery();
    const lit = { bright: 20, dim: 40, color: '#ff0000', intensity: 1, animation: 'none' } as TokenEntity['light'];
    const hidden = { ...state.objects.tokens.ghost!, x: 700, y: 1100, light: lit } as TokenEntity;
    const walls = { ...state.objects.walls, nook: wall('nook', 900, 950, 1000, 900, 'lvl-hall') };
    const table = await started({ ...state, objects: { ...state.objects, walls, tokens: { ...state.objects.tokens, ghost: hidden } } });
    const page = table.pages.of(ANA);
    expect(last(page, 'below-ground')!.floors[0]!.walls.map(({ p }) => p[0])).toEqual([1250]);
    expect(last(page, 'below-sight')!.floors[0]!.lights).toHaveLength(1);
    // The same light, not hidden, is one of the floor's: it shines, and who carries it is not said
    await table.set({ ...table.state(), objects: { ...table.state().objects, tokens: { ...table.state().objects.tokens, ghost: { ...hidden, isHidden: false } } } });
    await table.advance(500);
    expect(last(page, 'below-ground')!.floors[0]!.walls.map(({ p }) => p[0]).sort()).toEqual([1250, 900]);
    const floor = last(page, 'below-sight')!.floors[0]!;
    expect(floor.lights).toHaveLength(2);
    expect(floor.tokens.some(({ x }) => x === 700)).toBe(false);
  });

  const TORCH = { bright: 20, dim: 40, color: '#ff0000', intensity: 1, animation: 'none' } as TokenEntity['light'];
  /** The gallery with `ghost` changed and `measures` kept in the hall, which is dark at the Dweller's (1350, 850) and has a nook at x 900. */
  const haunted = (ghost: Partial<TokenEntity>, measures: Record<string, unknown> = {}): SceneState => {
    const state = gallery();
    const walls = { ...state.objects.walls, nook: wall('nook', 900, 950, 1000, 900, 'lvl-hall') };
    return { ...state, objects: { ...state.objects, walls, measures, tokens: { ...state.objects.tokens, ghost: { ...state.objects.tokens.ghost!, ...ghost } as TokenEntity } } } as SceneState;
  };
  const aura = { id: 'aura', kind: 'measure', shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], follows: 'ghost', aura: 30, light: TORCH, level: 'lvl-hall' };

  it('tells nothing of who stood in it either once the token goes or its light is put out, whatever light the GM\'s canvas still shows', async () => {
    const lit = haunted({ x: 1350, y: 750, light: TORCH });
    const { ghost, ...others } = lit.objects.tokens;
    for (const tokens of [others, { ...others, ghost: { ...ghost!, light: undefined } as unknown as TokenEntity }]) {
      const late = new LateCanvas();
      const table = await started(lit, false, late);
      late.waiting(true);
      await table.set({ ...lit, objects: { ...lit.objects, tokens } } as SceneState);
      await table.advance(1000);
      const page = table.pages.of(ANA);
      expect(seen(page)).toEqual(['1100,700']);
      expect(said(page)).not.toContain('"x":1350');
    }
  });

  it('tells nothing of who stands in the light of a hidden token, carried or an aura\'s, nor of the walls that cut it', async () => {
    for (const state of [haunted({ x: 1350, y: 750, light: TORCH }), haunted({ x: 1350, y: 750 }, { aura })]) {
      const table = await started(state);
      const page = table.pages.of(ANA);
      expect(seen(page)).toEqual(['1100,700']);
      expect(said(page)).not.toContain('"x":1350');
      expect(last(page, 'below-sight')!.floors[0]!.lights).toHaveLength(1);
      // In the open it lights the Dweller
      await table.set({ ...state, objects: { ...state.objects, tokens: { ...state.objects.tokens, ghost: { ...state.objects.tokens.ghost!, isHidden: false } } } });
      await table.advance(500);
      expect(seen(page)).toContain('1350,850');
    }
    const nook = await started(haunted({ x: 700, y: 1100 }, { aura }));
    expect(last(nook.pages.of(ANA), 'below-ground')!.floors[0]!.walls.map(({ p }) => p[0])).toEqual([1250]);
  });

  it('names nobody an aura lies around whom the player is not told of', async () => {
    const table = await started(haunted({ x: 700, y: 1100, isHidden: false, light: TORCH }, { aura }));
    const floor = last(table.pages.of(ANA), 'below-sight')!.floors[0]!;
    expect(floor.lights.filter(({ x }) => x === 700)).toHaveLength(2);
    expect(floor.lights.every((light) => light.token === undefined)).toBe(true);
    // One that stands in the opening is told of, and its aura with it
    const seenOne = await started(haunted({ x: 1200, y: 700, isHidden: false }, { aura }));
    const shown = last(seenOne.pages.of(ANA), 'below-sight')!.floors[0]!;
    expect(shown.tokens.map(({ id }) => id)).toContain(shown.lights.find(({ token: on }) => on !== undefined)?.token);
  });

  it('tells no door down there: an open one is not said, a closed one is a wall', async () => {
    const state = gallery();
    const door = (id: string, x: number, type: string, closed: boolean): WallSegment => ({ ...wall(id, x, 500, x, 900, 'lvl-hall'), type, closed } as WallSegment);
    const walls = { ...state.objects.walls, open: door('open', 1150, 'door', false), secret: door('secret', 1160, 'secret-door', false), shut: door('shut', 1050, 'door', true) };
    const table = await started({ ...state, objects: { ...state.objects, walls } });
    const told = last(table.pages.of(ANA), 'below-ground')!.floors[0]!.walls;
    expect(told.map(({ p }) => p[0]).sort()).toEqual([1050, 1250]);
    expect(told.every((one) => one.door === undefined)).toBe(true);
  });

  it('shows each player the tokens their own eyes reach through the opening', async () => {
    const table = await started(gallery());
    expect(seen(table.pages.of(BEN))).toEqual([]);
    const party = await started(gallery(), true);
    expect(seen(party.pages.of(BEN))).toEqual(['1100,700']);
  });

  it('tells a token down there in its last look while the next is read, and without one at once where it has none', async () => {
    const rig = lookRig();
    try {
      for (const [id, picture] of [['ring-rat', 'Rat tails.webp'], ['ring-dweller', 'Dweller claws.webp']] as const) rig.rings.set(id, ownRing(id, picture));
      const base = gallery();
      const wearing = (ring: string | null): SceneState => ({ ...base, objects: { ...base.objects, tokens: { ...base.objects.tokens, rat: { ...base.objects.tokens.rat!, look: { ring } } } } });
      const table = await started(wearing('ring-rat'));
      const ana = table.pages.of(ANA);
      const rings = (): (string | null)[] => ana.inbox.flatMap((body) => (body.t === 'below-sight' && body.floors[0]?.seen[0] !== undefined ? [body.looks?.[body.floors[0].seen[0].look ?? '']?.ring ?? null].map((name) => (name === null ? null : body.rings?.[name]?.picture.hash ?? null)) : []));
      const [rat, dweller] = [await sha256Hex(RAT_RING), await sha256Hex(IMAGES.get(`${RINGS}/Dweller claws.webp`)!)];
      const before = rings().length;
      expect(rings().at(-1)).toBe(rat);
      await table.set(wearing('ring-dweller'));
      for (let i = 0; i < 4; i++) await table.advance(100);
      expect([...new Set(rings().slice(before))]).toEqual([dweller]);
      await table.set(wearing(null));
      await table.advance(100);
      expect(rings().at(-1)).toBeNull();
      expect(last(ana, 'below-sight')?.keeps).toBe(true);
    } finally {
      rig.uninstall();
    }
  });

  it('keeps nothing of a token down there while no opening shows it', async () => {
    const rig = lookRig();
    try {
      for (const [id, picture] of [['ring-rat', 'Rat tails.webp'], ['ring-dweller', 'Dweller claws.webp']] as const) rig.rings.set(id, ownRing(id, picture));
      const store = fakeStoring();
      const slow = `${RINGS}/Dweller claws.webp`;
      const stored: AssetStoring = { ...store, refOf: (bytes, mime, use, path) => (path === slow ? new Promise(() => undefined) : store.refOf(bytes, mime, use, path)) };
      const wearing = (ring: string, open: boolean): SceneState => {
        const base = gallery({ surfaces: open ? [OPENING] : [] });
        return { ...base, objects: { ...base.objects, tokens: { ...base.objects.tokens, rat: { ...base.objects.tokens.rat!, look: { ring } } } } };
      };
      const table = await started(wearing('ring-rat', true), false, undefined, stored);
      const ana = table.pages.of(ANA);
      const later = async (state: SceneState): Promise<void> => { await table.set(state); for (let i = 0; i < 4; i++) await table.advance(500); };
      expect(last(ana, 'below-sight')?.floors[0]?.seen[0]?.look).toBeDefined();
      await later(wearing('ring-rat', false));
      expect(last(ana, 'below')?.view).toBeNull();
      await later(wearing('ring-dweller', true));
      const sight = last(ana, 'below-sight');
      expect(sight?.floors[0]?.seen).toHaveLength(1);
      expect([sight?.floors[0]?.seen[0]?.look, sight?.rings]).toEqual([undefined, undefined]);
    } finally {
      rig.uninstall();
    }
  });

  it('carries the colour of a token down there without a ring beside its look, where the look dyes something', async () => {
    const rig = lookRig();
    try {
      const base = gallery();
      const rat: TokenEntity = { ...base.objects.tokens.rat!, look: { ring: null, effects: [{ picture: 'art/a.webp', span: 2, at: 'front', tint: true }] }, ringColor: '#f16677' };
      const table = await started({ ...base, objects: { ...base.objects, tokens: { ...base.objects.tokens, rat } } });
      const seen = last(table.pages.of(ANA), 'below-sight')?.floors[0]?.seen[0];
      expect(seen?.ring).toBeNull();
      expect(seen?.look).toBeDefined();
      expect(seen?.lookColour).toBe('#f16677');
    } finally {
      rig.uninstall();
    }
  });

  it('lets them look past the edge of a floor smaller than the one below', async () => {
    const levels = [LEVELS[0]!, { ...LEVELS[1]!, background: 'maps/landing.png' }];
    const tokens = [who('ana', 'Ana', 100, 100, 'lvl-gallery', { vision: EYES, side: 'players' }), who('rat', 'Rat', 1400, 1900, 'lvl-hall')];
    const state = gallery({ levels, surfaces: [], tokens });
    const table = await started({ ...state, lighting: { ...state.lighting, ambient: 1 } });
    expect(last(table.pages.of(ANA), 'below')?.view?.world).toEqual({ width: SIDE, height: SIDE });
    expect(seen(table.pages.of(ANA))).toEqual(['1400,1900']);
  });

  it('counts a player\'s own character down there: it sees that floor for them, and always shows', async () => {
    const state = gallery();
    const down = who('pet', 'Pet', 1300, 600, 'lvl-hall', { vision: EYES, side: 'players' });
    OWNERS.pet = BEN;
    try {
      const table = await started({ ...state, objects: { ...state.objects, tokens: { ...state.objects.tokens, pet: down } } });
      expect(seen(table.pages.of(BEN))).toEqual(['1300,600']);
      expect(last(table.pages.of(BEN), 'below-sight')!.floors[0]!.tokens.find(({ x }) => x === 1300)?.vision).toBeDefined();
      expect(seen(table.pages.of(ANA))).toEqual(['1100,700']);
    } finally {
      delete OWNERS.pet;
    }
  });

  it('leaves out a token under the fog of either floor', async () => {
    for (const level of ['lvl-hall', 'lvl-gallery']) {
      const table = await started(gallery({ fog: [fogged('over', 1050, 650, 100, level)] }));
      expect(seen(table.pages.of(ANA)), level).toEqual([]);
      expect(said(table.pages.of(ANA))).not.toContain('"x":1100,"y":700');
    }
  });

  it('follows a token that walks through the opening, and takes it away as it leaves', async () => {
    const table = await started(gallery());
    const walk = async (x: number): Promise<string[]> => {
      const { objects } = table.state();
      await table.set({ ...table.state(), objects: { ...objects, tokens: { ...objects.tokens, rat: { ...objects.tokens.rat!, x } } } });
      await table.advance(200);
      return seen(table.pages.of(ANA));
    };
    expect(await walk(1150)).toEqual(['1150,700']);
    expect(await walk(950)).toEqual([]);
  });

  it('is nothing the moment the GM closes the opening or keeps the floor from being seen', async () => {
    const closings: ((state: SceneState) => SceneState)[] = [
      (state) => ({ ...state, objects: { ...state.objects, levelSurfaces: {} } }),
      (state) => ({ ...state, levels: [LEVELS[0]!, { ...LEVELS[1]!, sees: [] }] }),
    ];
    for (const close of closings) {
      const table = await started(gallery());
      expect(last(table.pages.of(ANA), 'below')?.view).not.toBeNull();
      await table.set(close(table.state()));
      expect(last(table.pages.of(ANA), 'below')?.view).toBeNull();
    }
  });

  /** The rat takes a step in the hall. */
  const step = (state: SceneState, x: number): SceneState => ({ ...state, objects: { ...state.objects, tokens: { ...state.objects.tokens, rat: { ...state.objects.tokens.rat!, x } } } });
  const opening = (state: SceneState, right: number): SceneState => ({ ...state, objects: { ...state.objects, levelSurfaces: { o: { ...OPENING, polygon: OPENING.polygon.map((point) => (point.x === 1400 ? { ...point, x: right } : point)) } } } });

  it('is gone at once also right after a token moved, however the GM closes the opening', async () => {
    const closings: ((state: SceneState) => SceneState)[] = [(state) => ({ ...state, objects: { ...state.objects, levelSurfaces: {} } }), (state) => opening(state, 1200)];
    for (const close of closings) {
      const table = await started(gallery());
      const page = table.pages.of(ANA);
      await table.set(step(table.state(), 1110));
      await table.advance(5);
      const [before, hurries] = [page.inbox.length, table.hurries];
      await table.set(close(table.state()));
      const views = page.inbox.slice(before).filter((message) => message.t === 'below').map((message) => message.view);
      expect(views[0]).toBeNull();
      expect(table.hurries).toBeGreaterThan(hurries);
    }
  });

  it('leaves nothing of a closed opening for who joins or comes back, and tells all of the next one', async () => {
    const table = await started(gallery());
    await table.set({ ...table.state(), objects: { ...table.state().objects, levelSurfaces: {} } });
    await table.advance(500);
    const page = table.pages.of(ANA);
    const before = page.inbox.length;
    table.share.resend(ANA);
    await table.settle();
    const again = page.inbox.slice(before);
    expect(again.some((message) => message.t === 'tokens')).toBe(true);
    expect(again.filter((message) => message.t.startsWith('below'))).toEqual([{ t: 'below', scene: expect.any(String), view: null }]);
    // The same opening again says its ground and sight again, though they are what they were
    const reopened = page.inbox.length;
    await table.set({ ...table.state(), objects: { ...table.state().objects, levelSurfaces: { o: OPENING } } });
    await table.advance(500);
    const next = page.inbox.slice(reopened).map((message) => message.t).filter((kind) => kind.startsWith('below'));
    expect(next).toEqual(['below', 'below-ground', 'below-sight']);
    // It is the same floor, by which a page finds what it remembers of it
    const [first, ...later] = page.all('below').flatMap(({ view }) => (view === null ? [] : [view.floors.map(({ id }) => id)]));
    expect(later).toEqual([first]);
  });

  it('reads the maps again with its assets: one mended to be whole shows nothing any more', async () => {
    const table = await started(gallery());
    let hole = true;
    // The gallery's map is transparent in one quarter, until its file is another
    table.belowPictures!.levelArt = (background) => Promise.resolve({ width: SIDE, height: SIDE, alpha: { width: 2, height: 2, opaque: new Uint8Array([1, 1, 1, background === 'maps/gallery.png' && hole ? 0 : 1]) } });
    await table.set({ ...table.state(), objects: { ...table.state().objects, levelSurfaces: {} } });
    table.share.refreshAssets();
    await table.advance(1000);
    const page = table.pages.of(ANA);
    expect(last(page, 'below')?.view?.box.x).toBeGreaterThan(990);
    hole = false;
    table.share.refreshAssets();
    await table.advance(1000);
    expect(last(page, 'below')?.view).toBeNull();
  });

  it('is told of an unlit floor too: all of it in the openings but what fog covers', async () => {
    const table = await started(gallery({ lit: false, fog: [fogged('over', 1300, 800, 100, 'lvl-hall')] }));
    const page = table.pages.of(ANA);
    expect(seen(page)).toEqual(['1100,700']);
    expect(last(page, 'below-ground')!.floors[0]).toMatchObject({ walls: [], zones: [] });
    expect(last(page, 'below-sight')!.floors[0]).toMatchObject({ lights: [] });
  });

  it('goes to nobody where the floor has no opening, or none below it', async () => {
    const whole = await started(gallery({ surfaces: [] }));
    expect(last(whole.pages.of(ANA), 'below')).toBeUndefined();
    const lowest = gallery();
    const tokens = Object.fromEntries(Object.entries(lowest.objects.tokens).map(([id, one]) => [id, { ...one, level: 'lvl-hall' }]));
    const table = await started({ ...lowest, objects: { ...lowest.objects, tokens } });
    expect(last(table.pages.of(ANA), 'below')).toBeUndefined();
  });
});
