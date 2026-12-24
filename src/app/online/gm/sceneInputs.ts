import {
  MAX_SIGHT_TOKENS, type JsonRecord, type SharedEffect, type SharedFogOperation, type SharedLightingScene, type SharedSight,
  type SharedVision, type SharedWall, type SightToken,
} from '../protocol/index.ts';
import { validateFogOperation } from '../../fog/fogOperationShape';
import type { MeasurementSettings } from '../../grid/measurementFormat';
import { lightList, readEmission } from '../../lighting/lightingObjects';
import { unitScaleOf } from '../../lighting/lightingUnits';
import { lightZoneList } from '../../lighting/lightZones';
import { stopsNothing } from '../../lighting/segments';
import { heldForSight } from '../../lighting/sightOnDrop';
import type { TokenEntity } from '../../types';
import type { FogOperation } from '../../types/fogTypes';
import type { WallSegment } from '../../types/wallTypes';
import type { LightEmission } from '../../types/lightingTypes';
import { findSense } from '../../gameSystems/senseRules';
import { tokenEffects, type SightRules } from '../../vision/sightRules';
import { tokenSenses } from '../../vision/tokenSenses';
import { wallList } from '../../vision/wallList';
import type { SceneState } from './atlasView.ts';
import { roundPlace } from './scenePicture.ts';
import { everyLevelObjects, levelObjects } from '../../levels/levelObjects';
import { GM_SIGHT_POLICY, sceneHasVision, sightPolicyFor, type SightPolicy } from '../../vision/tokenSightPolicy';
import { mapTokens } from '../../tokens/offMap';
import { isAura, measureList } from '../../measure/keptMeasures';
import { measureLightKey, measureLights } from '../../measure/measureLights';
import { hiddenFromPlayers } from '../../perception/framePerception';
import { playersLightMeasures } from '../../vision/playersLights';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** One stored fog operation as players get it: its geometry with the GM's drag offset applied, named `id`. */
export function sharedOperation(operation: FogOperation, id: string): SharedFogOperation {
  const ox = operation.offsetX ?? 0;
  const oy = operation.offsetY ?? 0;
  const erase = operation.isErasing;
  if (operation.type === 'rectangle') return { id, type: 'rectangle', erase, x: operation.x + ox, y: operation.y + oy, width: operation.width, height: operation.height };
  const points = operation.points.flatMap((point) => [point.x + ox, point.y + oy]);
  return operation.type === 'brush' ? { id, type: 'brush', erase, points, radius: operation.brushRadius } : { id, type: 'lasso', erase, points };
}

/**
 * The scene's committed fog in the order Atlas replays it (by time, then as stored), each with its
 * key in the store. Null when an operation cannot be read, which covers the whole map for the
 * players as it does in Atlas's own player frame.
 */
export function orderedFog(operations: Readonly<Record<string, FogOperation>>): (readonly [string, FogOperation])[] | null {
  try {
    return Object.entries(operations).map(([key, operation], index) => {
      validateFogOperation(operation);
      return { key, operation, index };
    }).sort((a, b) => a.operation.timestamp - b.operation.timestamp || a.index - b.index).map(({ key, operation }) => [key, operation] as const);
  } catch {
    return null;
  }
}

/**
 * A wall as players get it. A secret door is a plain wall while closed and an open door once
 * opened (light and sight read only `closed`); no wall says it is locked.
 */
export function sharedWall(wall: WallSegment): SharedWall {
  const closed = wall.closed ?? true;
  const door = wall.type === 'door' || (wall.type === 'secret-door' && !closed) ? { door: closed ? 'closed' as const : 'open' as const } : {};
  return {
    p: [wall.p1.x, wall.p1.y, wall.p2.x, wall.p2.y], ...door,
    ...(wall.direction && { direction: wall.direction }), ...((wall.blocks === 'sight' || wall.blocks === 'light') && { blocks: wall.blocks }), ...(wall.limited === true && { limited: true as const }),
  };
}

/** The parts of a lit scene that change seldom: its scale, walls, light zones and the senses of its collection. */
export function sharedLightingScene(
  state: SceneState,
  rules: SightRules,
  measurement: MeasurementSettings,
  walls: readonly WallSegment[] = wallList(levelObjects(state).walls),
): SharedLightingScene {
  const { unitDistance, cellSize } = unitScaleOf(measurement, state.grid);
  // A window stops a token and nothing players see by: their lighting never gets it, their tokens stop at it.
  const stops = walls.filter((wall) => wall.blocks === 'movement' && !stopsNothing(wall)).map((wall) => sharedWall(wall).p);
  return {
    cellSize,
    unitDistance,
    walls: walls.filter((wall) => wall.blocks !== 'movement').map(sharedWall),
    ...(stops.length > 0 && { stops }),
    zones: lightZoneList(levelObjects(state).lightZones).map((zone) => ({
      polygon: zone.polygon.flatMap((corner) => [corner.x, corner.y]), ambient: zone.ambient, ...(zone.ambientColor && { colour: zone.ambientColor }),
    })),
    senses: rules.definitions.map((definition): JsonRecord => ({ ...definition })),
  };
}

/**
 * How a vision token perceives, as the GM's sight works it out (`sightSources`). Its senses go out only where the
 * GM's rules know them: the players' page reads the sense list without its game system, so it would take a sense
 * the GM removed from it for the generic one of that id.
 */
function sharedVision(token: TokenEntity & { vision: NonNullable<TokenEntity['vision']> }, rules: SightRules): SharedVision {
  const how = rules.visionOf?.(token) ?? { senses: tokenSenses(token.vision, rules), ...(token.vision.range !== undefined && { sightRange: token.vision.range }) };
  const known = how.senses.filter((sense) => findSense(rules.definitions, sense.id, rules.system));
  return {
    senses: known.map(({ id, range }) => ({ id, ...(finite(range) && { range }) })),
    ...(finite(token.vision.angle) && { angle: token.vision.angle }),
    ...(finite(how.sightRange) && { sightRange: how.sightRange }),
    ...(how.pending === true && { pending: true as const }),
  };
}

export interface SightInputs {
  readonly state: SceneState;
  readonly rules: SightRules;
  /** The tokens the players see (`playerRollTokens`), by GM id. */
  readonly shown: ReadonlySet<string>;
  /** The random id players know a token or a placed light by. */
  tokenAlias(id: string): string;
  lightAlias(id: string): string;
  /** The map's measurement rules, which place the lights of its kept areas; without them those lights are left out. */
  readonly measurement?: Pick<MeasurementSettings, 'unitDistance' | 'coneAngle'>;
  /** Whose tokens go out with their vision: unset, every token's that sees (`GM_SIGHT_POLICY`); one player's own (`ownPolicy`), and their page lights the scene from those alone. */
  readonly policy?: SightPolicy;
}

/**
 * The vision a player's own token that sees nothing goes out with (vision off, or defeated): no sense and no normal
 * sight, so their page shows it where it stands, as the players' picture shows a vision token, and sees nothing by it.
 */
const SEES_NOTHING: SharedVision = Object.freeze({ senses: [], sightRange: 0 });

/**
 * One token as sight and light read it, or null for one players get nothing of: a hidden token,
 * or an unseen one that neither sees nor shines. A defeated token goes out without vision (`givesSight`, `sightPolicyFor`):
 * it sees nothing and is not the party's; a player's own one goes to them seeing nothing (`SEES_NOTHING`), so they still
 * see where it stands. An unseen token goes out with its place, size,
 * vision, light and blindness only.
 */
function sightToken(token: TokenEntity, inputs: SightInputs, policy: SightPolicy): SightToken | null {
  if (hiddenFromPlayers(token) || !finite(token.x) || !finite(token.y)) return null;
  const seen = inputs.shown.has(token.id);
  const vision = policy.givesSight(token) ? token.vision : undefined;
  const light = readEmission(token.light);
  if (!seen && vision === undefined && light === null) return null;
  const effects: SharedEffect[] = [...tokenEffects(token, inputs.rules.conditions)].filter((effect) => seen || effect === 'blinded');
  return {
    id: inputs.tokenAlias(token.id),
    x: roundPlace(token.x),
    y: roundPlace(token.y),
    size: finite(token.size) && token.size > 0 ? token.size : 1,
    ...(finite(token.rotation) && { rotation: token.rotation }),
    ...(vision ? { vision: sharedVision({ ...token, vision }, inputs.rules) } : policy.owned?.(token) === true && { vision: SEES_NOTHING }),
    ...(light && { light: sharedEmission(light) }),
    ...(effects.length > 0 && { effects }),
  };
}

/**
 * A light's emission as players get it, a slow smoulder as a pulse, which every player page draws
 * (one that does not know an animation stops on it). A placed area light goes out as a light at
 * its middle, its area left out.
 */
// ponytail: share a placed light's `area` too (`SharedLight.area`, as a kept area's light has it) once the players' page draws area lights; until then lava lights its room from its middle there.
function sharedEmission(emission: LightEmission): JsonRecord {
  return emission.animation === 'smoulder' ? { ...emission, animation: 'pulse' } : { ...emission };
}

const tenth = (value: number): number => Math.round(value * 10) / 10;

/**
 * The lights the level's kept areas give (`measureLights`), hidden areas too: the GM hid the mark,
 * not the fire. A circle's at its centre, a cone's as a beam, a square's and a line's at its middle
 * with the outline it glows from (`area`: a page that does not read it shines the light from the
 * middle). An aura's stands where light reads its token (where a held one was taken from) and
 * names that token while players are sent it (`sent`), so their page keeps the light on the token
 * as it moves there; the aura of a hidden token gives players none, as its carried light gives none.
 */
function sharedMeasureLights(inputs: SightInputs, sent: ReadonlySet<string>): SharedSight['lights'] {
  const { state, measurement } = inputs;
  const measures = measureList(levelObjects(state).measures);
  if (!measurement || !measures.some((measure) => measure.light !== undefined)) return [];
  const held = heldForSight(state);
  const tokens = mapTokens(levelObjects(state));
  // Every token places the areas that follow it, a hidden one too: an area grouped with it keeps its light, and that light waits for the drop as the GM's does.
  const places = Object.fromEntries(Object.values(tokens).map((token) => [token.id, { ...token, ...held[token.id] }]));
  const bearers = new Map(measures.flatMap((measure): [string, string][] => (isAura(measure) && sent.has(measure.follows) ? [[measureLightKey(measure.id), measure.follows]] : [])));
  return measureLights({ measures: playersLightMeasures(measures, tokens), scale: unitScaleOf(measurement, state.grid), coneAngle: measurement.coneAngle }, places).map((light) => {
    const bearer = bearers.get(light.key);
    return {
      id: inputs.lightAlias(light.key), x: light.x, y: light.y, emission: sharedEmission(light.emission), ...(finite(light.rotation) && { rotation: light.rotation }),
      ...(light.area && { area: light.area.flatMap(({ x, y }) => [tenth(x), tenth(y)]) }),
      ...(bearer !== undefined && { token: inputs.tokenAlias(bearer) }),
    };
  });
}

/** The parts of a lit scene that change while it is played: its lighting, its lights that are switched on (those of kept areas among them), its tokens and the held ones. */
export function sharedSight(inputs: SightInputs): SharedSight {
  const { state } = inputs;
  const policy = sightPolicyFor(inputs.policy ?? GM_SIGHT_POLICY, inputs.rules);
  const every = Object.values(mapTokens(levelObjects(state))).flatMap((token) => {
    const entry = sightToken(token, inputs, policy);
    return entry === null ? [] : [{ entry, id: token.id }];
  });
  // In the store's order, which sight keeps; past the limit those that see come first.
  const tokens = every.length <= MAX_SIGHT_TOKENS ? every : [...every].sort((a, b) => Number(b.entry.vision !== undefined) - Number(a.entry.vision !== undefined)).slice(0, MAX_SIGHT_TOKENS);
  const sent = new Set(tokens.map(({ id }) => id));
  const held = Object.entries(heldForSight(state)).flatMap(([id, at]) => (sent.has(id) && finite(at.x) && finite(at.y) ? [{ id: inputs.tokenAlias(id), x: roundPlace(at.x), y: roundPlace(at.y) }] : []));
  return {
    lighting: { ...state.lighting },
    lights: [...lightList(levelObjects(state).lights).filter((light) => light.hidden !== true).map((light) => ({
      id: inputs.lightAlias(light.id), x: light.x, y: light.y, emission: sharedEmission(light.emission),
      ...(finite(light.rotation) && { rotation: light.rotation }), ...(finite(light.activeBelowAmbient) && { activeBelowAmbient: light.activeBelowAmbient }),
    })), ...sharedMeasureLights(inputs, sent)],
    tokens: tokens.map(({ entry }) => entry),
    held,
    // No vision token players get while the scene has one (every one hidden, or on another floor): the players'
    // sight is none, not all (`selectSight`, `computeSight`).
    ...(!every.some(({ entry }) => entry.vision) && sceneHasVision(mapTokens(everyLevelObjects(state))) && { blind: true as const }),
  };
}
