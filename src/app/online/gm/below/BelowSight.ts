import type { SharedBelowFloor, SharedBelowGround, SharedLight } from '../../protocol/index.ts';
import { FogCoverageCache } from '../../../fog/FogCoverageCache';
import { heldForSight } from '../../../lighting/sightOnDrop';
import { levelObjects } from '../../../levels/levelObjects';
import { levelMapKey } from '../../../levels/sceneLevels';
import { shownAt } from '../../../levels/levelStack';
import { hiddenFromPlayers } from '../../../perception/framePerception';
import type { FloorLight, PartyLighting } from '../../../perception/playersPerception';
import { mapTokens } from '../../../tokens/offMap';
import type { TokenEntity } from '../../../types';
import type { FogOperation } from '../../../types/fogTypes';
import type { WallSegment } from '../../../types/wallTypes';
import { perceptionOptions } from '../../../vision/perception';
import { selectSight } from '../../../vision/selectSight';
import { SEES_ALL, type Sight } from '../../../vision/sight';
import { SightBelow } from '../../../vision/throughSight';
import { tokenFacing } from '../../../vision/visionCone';
import { PerceptionMemo, tokenPerception } from '../../../vision/tokenPerception';
import type { SightPolicy } from '../../../vision/tokenSightPolicy';
import { wallList } from '../../../vision/wallList';
import type { LightingSource } from '../atlasLighting.ts';
import type { SceneState } from '../atlasView.ts';
import type { FloorSight } from '../floorSight.ts';
import { sharedLightingScene, sharedSight } from '../sceneInputs.ts';
import type { SharedFogLog } from '../sharedFogLog.ts';
import type { FloorBelow } from './BelowView.ts';
import { boxesMeet, litSurroundings, wallsBetween, type Source, type WorldBox } from './shownBelow.ts';

/** The random ids players know what lies on a floor below by. */
export interface BelowAliases {
  token(tokenId: string): string;
  light(key: string): string;
  fog(key: string): string;
}

/** The floor players stand on, as they look down from it. */
export interface LookingFrom {
  readonly state: SceneState;
  /** What these eyes see of their own floor; null while an unlit floor hides nothing or a lit one cannot tell (`lit`). */
  readonly seen: PartyLighting | null;
  readonly lit: boolean;
  /** Whether a roof that cannot be read covers their floor: then no token is seen through it. */
  readonly roofed: boolean;
}

/** The part of a floor's fog that lies where the openings show it: what else is fogged down there is not said. */
export function fogThere(fog: Readonly<Record<string, FogOperation>>, box: WorldBox): Record<string, FogOperation> {
  return Object.fromEntries(Object.entries(fog).filter(([, operation]) => {
    try {
      return boxesMeet(fogBounds(operation), box);
    } catch {
      // One that cannot be read covers everything, as it does on the floor itself
      return true;
    }
  }));
}

function fogBounds(operation: FogOperation): WorldBox {
  const [ox, oy] = [operation.offsetX ?? 0, operation.offsetY ?? 0];
  if (operation.type === 'rectangle') {
    const { x, y, width, height } = operation;
    return { x: Math.min(x, x + width) + ox, y: Math.min(y, y + height) + oy, width: Math.abs(width), height: Math.abs(height) };
  }
  const by = operation.type === 'brush' ? operation.brushRadius : 0;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of operation.points) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  if (![left, top, right, bottom].every(Number.isFinite)) throw new RangeError('A fog operation without readable points');
  return { x: left - by + ox, y: top - by + oy, width: right - left + 2 * by, height: bottom - top + 2 * by };
}

/** What a floor below is told as: its ground, its lights and tokens, and which GM token each token told is. */
export interface FloorTold {
  readonly ground: SharedBelowGround;
  readonly floor: Omit<SharedBelowFloor, 'seen'>;
  /** The GM's tokens players see there. */
  readonly seen: readonly TokenEntity[];
}

/**
 * What one set of eyes sees of one floor below theirs through the openings, by the rules of the GM's own picture of it
 * (`throughSight`): the sight of their own floor where the openings let it through and that of their characters down
 * there, that floor's light, and the fog of both. Only what bears on the openings is told: the lights that reach
 * them, the walls in the way of those, the characters who look at them, and the tokens seen there.
 */
export class BelowSight {
  private readonly through = new SightBelow();
  private readonly memo = new PerceptionMemo();
  private readonly fogAbove = new FogCoverageCache();
  private fogged: { readonly of: Readonly<Record<string, FogOperation>>; readonly box: WorldBox; readonly told: SharedBelowGround['fog'] } | null = null;
  private ground: (Pick<SharedBelowGround, 'walls' | 'zones'> & { readonly by: readonly unknown[] }) | null = null;
  private own: { readonly from: Sight; readonly policy: SightPolicy; readonly sight: Sight } | null = null;

  constructor(private readonly aliases: BelowAliases, private readonly fog: SharedFogLog) {}

  /** What is told of `below`, where `policy`'s characters see for these eyes; null while a lit floor cannot tell what is seen of it. */
  read(below: FloorBelow, model: FloorSight, state: SceneState, from: LookingFrom, source: LightingSource | null, policy: SightPolicy): FloorTold | null {
    const light = model.light();
    const { box } = below.shown;
    const fog = this.fogOf(levelObjects(state).fog, box);
    const lighting = light.lit ? light.lighting : null;
    if (light.lit !== from.lit || (from.lit && (from.seen === null || lighting === null || source === null))) return null;
    const shown = this.seen(below, model, state, from, light, policy, source);
    const seen = Object.values(mapTokens(levelObjects(state))).filter((token) => shown.has(token.id));
    if (lighting === null || source === null) {
      const tokens = seen.map((token) => ({ id: this.aliases.token(token.id), x: token.x, y: token.y, size: token.size && token.size > 0 ? token.size : 1, ...(token.rotation !== undefined && { rotation: token.rotation }) }));
      return { ground: { walls: [], zones: [], fog }, floor: { lights: [], tokens, held: [] }, seen };
    }
    const ids = new Map<string, string>();
    const keys = new Map<string, string>();
    const told = sharedSight({
      state, rules: source.rules(), shown, measurement: source.measurement(), policy,
      tokenAlias: (id) => remember(ids, this.aliases.token(id), id),
      // A kept area's light is asked for by its key, a placed light by its id.
      lightAlias: (id) => remember(keys, this.aliases.light(id), id.startsWith('measure:') ? id : `light:${id}`),
    });
    const { reaching, sources } = this.reaching(below, model, lighting, policy, state);
    const lit: SharedLight[] = told.lights.filter(({ id }) => reaching.has(keys.get(id)!));
    const tokens = told.tokens.flatMap((token) => {
      const id = ids.get(token.id)!;
      if (shown.has(id)) return [token];
      const { light: carried, ...unlit } = token;
      // A light carried where players do not look is a light of its own to them: who carries it is not said.
      if (carried !== undefined && reaching.has(`token:${id}`)) lit.push({ id: this.aliases.light(`token:${id}`), x: token.x, y: token.y, emission: carried, rotation: tokenFacing(token.rotation) });
      return token.vision !== undefined && reaching.has(`eyes:${id}`) ? [unlit] : [];
    });
    const sent = new Set(tokens.map(({ id }) => id));
    // An aura names its token only to who is told of that token.
    const lights = lit.map(({ token, ...light }): SharedLight => ({ ...light, ...(token !== undefined && sent.has(token) && { token }) }));
    const ground = this.groundOf(below, state, source, fog, [lighting.reaches, this.ownSight(lighting.sight, state, policy)], sources);
    return { ground, floor: { lights, tokens, held: told.held.filter(({ id }) => sent.has(id)) }, seen };
  }

  /** The fog there as it is told, the same while it and the openings stay. */
  private fogOf(of: Readonly<Record<string, FogOperation>>, box: WorldBox): SharedBelowGround['fog'] {
    if (this.fogged?.of !== of || this.fogged.box !== box) this.fogged = { of, box, told: this.fog.shared(fogThere(of, box), (key) => this.aliases.fog(key)) };
    return this.fogged.told;
  }

  /** The walls and zones that bear on the openings, worked out anew only when they or what they stand in the way of (`cutBy`) changed. */
  private groundOf({ shown }: FloorBelow, state: SceneState, source: LightingSource, fog: SharedBelowGround['fog'], cutBy: readonly unknown[], sources: readonly Source[]): SharedBelowGround {
    const { walls, lightZones } = levelObjects(state);
    const rules = source.rules();
    const by = [walls, lightZones, state.grid, rules, shown, ...cutBy];
    if (this.ground === null || by.some((input, at) => input !== this.ground?.by[at])) {
      const near = wallsBetween(wallList(walls).filter(stands), sources, litSurroundings(shown.box, state.grid?.size ?? 0));
      const scene = sharedLightingScene({ ...state, objects: { ...state.objects, walls: Object.fromEntries(near.map((wall) => [wall.id, wall])) } }, rules, source.measurement());
      this.ground = { by, walls: scene.walls.map(({ door: _door, ...wall }) => wall), zones: scene.zones.filter(({ polygon }) => shown.touches(cornersOf(polygon))) };
    }
    return { walls: this.ground.walls, zones: this.ground.zones, fog };
  }

  /** The tokens of the floor these eyes see: standing in an opening, in the light and sight that reach them there, under no fog of either floor and no roof. */
  private seen(below: FloorBelow, model: FloorSight, state: SceneState, from: LookingFrom, light: FloorLight, policy: SightPolicy, source: LightingSource | null): ReadonlySet<string> {
    const tokens = mapTokens(levelObjects(state));
    const above = this.fogAbove.get(levelObjects(from.state).fog, levelMapKey(from.state.mapPath, from.state));
    if (above === null || from.roofed) return new Set();
    const options = perceptionOptions(source?.rules(), heldForSight(state), policy);
    const lit = light.lit && light.lighting !== null && from.seen !== null
      ? tokenPerception(this.through.of(from.seen.sight, this.ownSight(light.lighting.sight, state, policy)), light.lighting.ambient, light.lighting.reaches, tokens, options, this.memo)
      : undefined;
    const perceived = model.frame(lit, options.policy);
    return new Set(Object.values(tokens).flatMap((token) => {
      const at = { x: token.x, y: token.y };
      if (hiddenFromPlayers(token) || shownAt(below.shown.stack, at) !== below.shown.index || above.covers(at)) return [];
      return (perceived?.(token.id) ?? 'seen') === 'seen' ? [token.id] : [];
    }));
  }

  /** What lights the openings or looks at them: the lights and tokens by their keys, and each as a source its walls are cut by. */
  private reaching({ shown }: FloorBelow, model: FloorSight, { sight, reaches }: PartyLighting, policy: SightPolicy, state: SceneState): { readonly reaching: ReadonlySet<string>; readonly sources: readonly Source[] } {
    const reaching = new Set<string>();
    const sources: Source[] = [];
    for (const [at, reach] of reaches.entries()) {
      if (!shown.lights(reach)) continue;
      reaching.add(model.lightKeys()[at]!);
      sources.push({ from: reach.parts === undefined ? [reach.origin] : reach.polygon, range: reach.dim });
    }
    const own = this.ownSight(sight, state, policy);
    for (const region of own === SEES_ALL ? [] : own.regions) {
      if (region.polygon !== null && !shown.touches(region.polygon)) continue;
      reaching.add(`eyes:${region.tokenId}`);
      if (region.polygon !== null) sources.push({ from: [region.origin], range: region.radius });
    }
    return { reaching, sources };
  }

  /** What these eyes' own characters down there see of the floor, the same object while the party's sight of it is. */
  private ownSight(party: Sight, state: SceneState, policy: SightPolicy): Sight {
    if (this.own?.from !== party || this.own.policy !== policy) this.own = { from: party, policy, sight: selectSight(party, mapTokens(levelObjects(state)), policy) };
    return this.own.sight;
  }
}

/** Whether a wall stands in the way of light or sight: an open door does in neither's, and where one is, is not said. */
const stands = (wall: WallSegment): boolean => wall.closed !== false || (wall.type !== 'door' && wall.type !== 'secret-door');

function remember(known: Map<string, string>, alias: string, id: string): string {
  known.set(alias, id);
  return alias;
}

const cornersOf = (flat: readonly number[]): { x: number; y: number }[] => Array.from({ length: flat.length / 2 }, (_, at) => ({ x: flat[at * 2]!, y: flat[at * 2 + 1]! }));
