import { Container } from 'pixi.js';
import type { GridGeometry } from '../../grid/gridDistance';
import type { MeasurementSettings } from '../../grid/measurementFormat';
import { AreaOnMapMemo, type AreaMap, type AreaOnMap } from '../../measure/areaOnMap';
import { AuraOnMapMemo, type PlacedAura } from '../../measure/auraArea';
import type { MeasureEffect } from '../../measure/measureEffects';
import { auraLabelText, measureLabelText } from '../../measure/measureLabelText';
import { tokensInArea, type AreaToken } from '../../measure/measureTokens';
import type { Measurement } from '../../measure/measureTypes';
import type { HeightAt } from '../../measure/tokenHeight';
import type { Point } from '../../types/visionTypes';
import type { TokenSeen } from '../../vision/measureOrigin';
import type { MeasureParts } from '../measurePartsVisibility';
import { destroyTree } from '../utils/destroyTree';
import { drawMeasurement, drawMeasureOutline, drawMeasurePoint, measureLabelTarget } from '../utils/measureDrawing';
import { MeasureInk, type MeasureInkLayer } from '../utils/measureInk';
import { MeasureLabel } from '../utils/measureLabel';
import type { LabelTarget } from '../utils/measureLabelLayout';
import { AreaBody, type BodyLook } from './AreaBody';
import { AreaTokenRings, markedTokens } from './AreaTokenRings';
import type { AreaEffects } from './effects/AreaEffects';
import { legDistances, rulerRise } from './measureDistances';
import { MeasureGlow } from './MeasureGlow';
import { PRESENT, type Presence } from './measurePresence';
import { PlayersLabel } from './PlayersLabel';

/** A leg's label beside the distance's: the same pill, smaller. */
const LEG_LABEL_SIZE = 0.8;
const NO_TOKENS: readonly string[] = [];
const NOWHERE: Point = { x: 0, y: 0 };

/** What every measurement is drawn by: the zoom it shows at, the map's grid and rules, and the theme's accent. */
export interface MeasureLook {
  readonly zoom: number;
  readonly grid: GridGeometry;
  readonly settings: MeasurementSettings;
  /** The colour of a measurement that names none. */
  readonly accent: number;
  /** How high the token at a point stands, for the GM and for who sees only some tokens: a ruler counts the height between its two ends. Without it, none. */
  readonly heightAt?: HeightAt | null;
  /** What of the map shapes an area: its walls, its rules, and whether its cells are counted. */
  readonly map: AreaMap;
  /** The tokens of the level shown, read only for an area that marks the tokens in it. */
  readonly tokens: () => Readonly<Record<string, AreaToken>>;
  /** How much wider than its art a token is drawn with its ring (the scene's token ring size). */
  readonly ringScale: number;
}

/** Where a measurement's pieces are drawn. */
export interface MeasureSurfaces {
  /** Under the tokens and the lighting: the bodies of areas. */
  readonly bodies: Container;
  /** What plays the effects of the bodies; without it every body keeps its wash. */
  readonly effects?: AreaEffects;
  /** Above the lighting, for everyone: rulers, and the rings on the tokens in an area. */
  readonly shapes: MeasureInkLayer;
  /**
   * Above the lighting, for the GM alone: the outline of every area, which must be read in a dark
   * room too. Without it an area has no outline and no dot where it starts: where players look at
   * the canvas itself, the outline of an area cut by walls would draw rooms they have not seen.
   */
  readonly outlines?: MeasureInkLayer;
  readonly labels: Container;
}

interface Drawn {
  readonly measurement: Measurement;
  readonly color: number | null;
  /** An area stops at walls. */
  readonly walls: boolean;
  /** Where an aura lies around its token now; null for every other measurement. */
  readonly aura: PlacedAura | null;
  /** The look its body is drawn with, and what tells its pattern from another's; null for the plain wash. */
  readonly look: BodyLook | null;
}

/** What an area's drawing is made from: drawn from the same again, it is the same drawing. */
interface Inked {
  readonly onMap: AreaOnMap;
  readonly tint: number;
  readonly zoom: number;
  readonly tokens: readonly string[];
  readonly text: string;
  readonly effect: MeasureEffect | null;
}

/**
 * One measurement on the map. A ruler: its line in ink, its distance, and for one with corners each
 * leg's length, small, at the leg's middle. An area: its body under the lighting (`AreaBody`), its
 * outline in ink for the GM where there is a layer for it (`MeasureSurfaces.outlines`), its size,
 * and while it is `marked` (being drawn, or pointed at) a ring
 * on every token in it and their number on its label. An aura is the area around its token
 * (`PlacedAura`): it says how far it reaches above its top edge, has no dot where it starts, since
 * its token stands there, and never marks or counts that token. The labels are one part, shown and
 * hidden together. What its distance says of tokens (their number in an area, the height of those
 * under a ruler's ends) is the GM's reading; where the players' differs, a label of their own
 * stands in its place in their picture (`labelForPlayers`).
 */
export class DrawnMeasure {
  readonly distance = new MeasureLabel();
  /** What shows or hides the measurement. The same object for its life. */
  readonly parts: MeasureParts;
  private readonly ink: MeasureInk;
  private readonly body: AreaBody;
  private readonly rings: AreaTokenRings;
  private readonly area = new AreaOnMapMemo();
  private readonly auraArea = new AuraOnMapMemo();
  private readonly labels = new Container({ label: 'measure-labels-of-one', eventMode: 'none', interactiveChildren: false });
  private readonly legs: MeasureLabel[] = [];
  /** The distance as the players read it, in the GM's label's place in their picture. */
  private readonly playersLabel = new PlayersLabel(this.labels, this.distance.view);
  /** The GM's distance, and the height it counts between a ruler's ends (cells). */
  private gmText = '';
  private gmRise = 0;
  /** The height the players' reading was last worked out for, and what it came to: asked at every frame, written at none while it stays. */
  private playersRise: { readonly rise: number; readonly text: string } | null = null;
  private drawn: Drawn | null = null;
  /** How far it is on the map (`present`), and how far from where it lies it is drawn (`shift`). */
  private presence: Presence = PRESENT;
  private offset: Point = NOWHERE;
  /** The glow it plays once pinned; made the first time. */
  private glowing: MeasureGlow | null = null;
  /** The area as it is drawn now; null for a ruler and while nothing is drawn. */
  private inked: Inked | null = null;
  private look: MeasureLook | null = null;
  /** The tokens in the area as last counted, and what they were counted from. */
  private counted: { readonly onMap: AreaOnMap; readonly record: object; readonly ids: readonly string[] } | null = null;

  /** `marked`: an area drawn here marks the tokens in it from the start. */
  constructor(private readonly surfaces: MeasureSurfaces, private marked = false) {
    this.ink = new MeasureInk(surfaces.shapes);
    this.body = new AreaBody(surfaces.bodies, surfaces.effects);
    this.rings = new AreaTokenRings(surfaces.shapes);
    this.labels.addChild(this.distance.view);
    surfaces.labels.addChild(this.labels);
    const { ink, body, rings, distance, playersLabel } = this;
    this.parts = {
      shape: {
        get visible(): boolean { return ink.shape.visible; },
        set visible(visible: boolean) {
          ink.shape.visible = visible;
          body.view.visible = visible;
        },
      },
      label: this.labels,
      marks: {
        get rings() { return rings.rings; },
        gmLabel: distance.view,
        get playersLabel() { return playersLabel.view; },
        labelForPlayers: (count, seen) => this.labelForPlayers(count, seen),
      },
    };
  }

  /** The measurement drawn; null while nothing is. */
  get measurement(): Measurement | null {
    return this.drawn?.measurement ?? null;
  }

  /**
   * How far it is on the map (`MeasurePresence`): every piece fades with it and grows about where
   * it starts (an aura's token), the labels with them, the rings on tokens only fade.
   */
  present(presence: Presence): void {
    this.presence = presence;
    this.place();
  }

  /**
   * Draws it `offset` world pixels from where it lies: with its token, drawn on its way to where
   * the store has it. The rings stay on their tokens. True when that moved it.
   */
  shift(offset: Point): boolean {
    if (offset.x === this.offset.x && offset.y === this.offset.y) return false;
    this.offset = offset;
    this.place();
    return true;
  }

  /** How far from where it lies it is drawn (`shift`). */
  get shifted(): Point {
    return this.offset;
  }

  private place(): void {
    const { alpha, grow } = this.presence;
    const { offset, drawn } = this;
    const about = drawn?.aura?.shaped.origin ?? drawn?.measurement.points[0] ?? NOWHERE;
    this.ink.present(alpha, grow, about, offset);
    this.rings.present(alpha);
    for (const view of [this.body.view, this.labels]) {
      view.alpha = alpha;
      view.scale.set(grow);
      view.pivot.set(about.x, about.y);
      view.position.set(about.x + offset.x, about.y + offset.y);
    }
  }

  /** Stands as at `zoom` until the returned function puts it back: its labels (`MeasureLabel.standFor`), and a ruler's line and the rings, in screen pixels, drawn again; an area's outline is the GM's alone. */
  standFor(zoom: number): () => void {
    const { drawn, look } = this;
    const drawnAt = drawn?.measurement.shape === 'ruler' && look && zoom !== look.zoom ? look.zoom : null;
    if (drawnAt !== null) this.inkAt(zoom);
    const restores = [this.rings.standFor(zoom), ...[this.distance, ...this.legs, this.playersLabel].map((label) => label.standFor(zoom))];
    return () => {
      restores.forEach((restore) => restore());
      if (drawnAt !== null) this.inkAt(drawnAt);
    };
  }

  /** The container of its labels, for what stands with them (the pin). */
  get labelLayer(): Container {
    return this.labels;
  }

  /**
   * Draws `measurement` in `color` (null: the accent); an area stops at walls unless `walls` is
   * false, an aura lies where `aura` places it, and a body takes the look `effect` names. An area
   * that comes out the same as the one drawn (a circle dragged around at one size, an aura whose
   * token stands on the same cells) is left as it is.
   */
  draw(measurement: Measurement, color: number | null, look: MeasureLook, walls = true, aura: PlacedAura | null = null, effect: BodyLook | null = null): void {
    this.drawn = { measurement, color, walls, aura, look: effect };
    this.redraw(look, false);
  }

  /**
   * Draws it again as it is: the zoom, the theme, the grid, the rules, the walls or the tokens
   * changed. `anew` unless the caller knows that only the measurement may be another.
   */
  redraw(look: MeasureLook, anew = true): void {
    const drawn = this.drawn;
    if (!drawn) return;
    this.look = look;
    const { measurement, color } = drawn;
    const { zoom, grid, settings } = look;
    const tint = color ?? look.accent;
    const ruler = measurement.shape === 'ruler';
    const onMap = this.onMap(look);
    const tokens = onMap && this.marked ? this.tokensIn(onMap, look) : NO_TOKENS;
    const rise = rulerRise(measurement, settings, look.heightAt);
    const text = this.text(drawn, look, tokens.length, rise);
    const effect = drawn.look?.effect ?? null;
    const inked: Inked | null = onMap && { onMap, tint, zoom, tokens, text, effect };
    const before = this.inked;
    this.inked = inked;
    if (!anew && inked && before && before.onMap === onMap && before.tint === tint && before.zoom === zoom && before.tokens === tokens && before.text === text && before.effect === effect) return;
    // Its pattern holds on to where the area starts: an aura's to the middle of its shape, which goes with its token.
    const origin = drawn.aura?.shaped.origin ?? measurement.points[0];
    this.body.draw(onMap, tint, grid, drawn.look && origin ? { ...drawn.look, origin } : null);
    const { shapes, outlines } = this.surfaces;
    this.ink.onto(ruler || !outlines ? shapes : outlines);
    this.inkAt(zoom);
    this.rings.show(tokens.length > 0 ? markedTokens(tokens, look.tokens(), grid.size, look.ringScale) : [], tint, zoom);
    this.gmText = text;
    this.gmRise = rise;
    this.playersLabel.drawnAnew();
    this.playersRise = null;
    this.distance.show(text, labelTarget(drawn), zoom, grid.size);
    const legs = ruler ? legDistances(grid, measurement.points, settings) : [];
    this.fitLegs(legs.length);
    legs.forEach(({ from, to, distance }, index) => this.legs[index]!.show(distance, { beside: [from, to] }, zoom, grid.size));
  }

  /**
   * Marks the tokens in the area, or stops: while it is drawn or pointed at they are ringed and
   * counted. True when that changed what is drawn.
   */
  setMarked(marked: boolean, look: MeasureLook): boolean {
    if (marked === this.marked) return false;
    this.marked = marked;
    return this.redrawArea(look);
  }

  /** The tokens of the map are others, or stand elsewhere: an area that marks its tokens counts them again. True when it did. */
  tokensChanged(look: MeasureLook): boolean {
    return this.marked && this.redrawArea(look);
  }

  /** Draws an area again, by other walls; a ruler has none to stop at. True when it is an area. */
  redrawArea(look: MeasureLook): boolean {
    if (!this.drawn || this.drawn.measurement.shape === 'ruler') return false;
    this.redraw(look);
    return true;
  }

  /** The ids of the tokens in the area as it lies on the map now, marked or not; none for a ruler. */
  tokens(look: MeasureLook): readonly string[] {
    const onMap = this.onMap(look);
    return onMap ? this.tokensIn(onMap, look) : NO_TOKENS;
  }

  /** Takes the drawing away; the labels are hidden by whoever shows and hides the parts. */
  clear(): void {
    this.drawn = null;
    this.inked = null;
    this.counted = null;
    this.area.forget();
    this.auraArea.forget();
    this.ink.clear();
    this.body.clear();
    this.rings.clear();
    this.glowing?.stop();
    this.fitLegs(0);
  }

  /** Glows along its outline (a ruler: its path) in its colour once: it was just pinned (`MeasureGlow`). */
  glow(): void {
    const { drawn, look } = this;
    if (!drawn || !look) return;
    const rings = this.inked?.onMap.area.rings;
    const paths = rings ? rings.map((points) => ({ points, closed: true })) : [{ points: drawn.measurement.points, closed: false }];
    const about = drawn.aura?.shaped.origin ?? drawn.measurement.points[0] ?? NOWHERE;
    (this.glowing ??= new MeasureGlow(this.labels)).play(paths, drawn.color ?? look.accent, look.zoom, about);
  }

  destroy(): void {
    this.glowing?.destroy();
    this.rings.destroy();
    this.ink.destroy();
    this.body.destroy();
    destroyTree(this.labels);
  }

  private onMap(look: MeasureLook): AreaOnMap | null {
    const drawn = this.drawn;
    if (!drawn || drawn.measurement.shape === 'ruler') return null;
    return drawn.aura ? this.auraArea.get(drawn.aura, look.map, drawn.walls) : this.area.get(drawn.measurement, look.map, drawn.walls);
  }

  /** What its label says: with `tokens` in an area, and a ruler with `rise` cells of height between the tokens under its ends. */
  private text({ measurement, aura }: Drawn, look: MeasureLook, tokens: number, rise: number): string {
    return aura ? auraLabelText(aura.cells, look.settings, tokens) : measureLabelText(measurement, look.grid, look.settings, tokens, rise);
  }

  /** Counted again only for another area or other tokens. */
  private tokensIn(onMap: AreaOnMap, look: MeasureLook): readonly string[] {
    const record = look.tokens();
    const counted = this.counted;
    if (counted && counted.onMap === onMap && counted.record === record) return counted.ids;
    const bearer = this.drawn?.aura?.measure.follows;
    const ids = tokensInArea(Object.values(record), onMap.area, look.map.cells ? look.map.grid : null, onMap.cells).filter((id) => id !== bearer);
    this.counted = { onMap, record, ids };
    return ids;
  }

  /**
   * The distance as the players read it: an area's size with the `count` tokens they see in it, a
   * ruler's length with the height only of the tokens they see under its ends (`seen`). Where that
   * is what the GM's label says, false: that label is theirs too. Else their own label is written
   * where the GM's stands (`PlayersLabel`), and true.
   */
  private labelForPlayers(count: number, seen: TokenSeen): boolean {
    const { drawn, look } = this;
    if (!drawn || !look) return false;
    const text = this.textForPlayers(drawn, look, count, seen);
    if (text === this.gmText) return false;
    this.playersLabel.write(text, labelTarget(drawn), look.zoom, look.grid.size);
    return true;
  }

  /** The players' distance. A ruler's is asked at every frame, so it is written out only for another height than last time. */
  private textForPlayers(drawn: Drawn, look: MeasureLook, count: number, seen: TokenSeen): string {
    if (drawn.measurement.shape !== 'ruler') return this.rings.rings.length > 0 ? this.text(drawn, look, count, 0) : this.gmText;
    const rise = rulerRise(drawn.measurement, look.settings, look.heightAt, seen);
    if (rise === this.gmRise) return this.gmText;
    if (this.playersRise?.rise !== rise) this.playersRise = { rise, text: this.text(drawn, look, 0, rise) };
    return this.playersRise.text;
  }

  /** Inks it at `zoom`: a ruler's line, or an area's outline and the dot where it starts where it has a layer for them. */
  private inkAt(zoom: number): void {
    const { drawn, look, inked } = this;
    if (!drawn || !look) return;
    const { measurement, aura, color } = drawn;
    const tint = color ?? look.accent;
    const origin = measurement.points[0];
    this.ink.begin(zoom);
    if (measurement.shape === 'ruler') drawMeasurement(this.ink, tint, measurement, look.settings.coneAngle);
    else if (this.surfaces.outlines) {
      if (inked) drawMeasureOutline(this.ink, tint, inked.onMap.area.rings);
      if (origin && !aura) drawMeasurePoint(this.ink, tint, origin, true);
    }
  }

  /** As many leg labels as legs to name. */
  private fitLegs(count: number): void {
    while (this.legs.length > count) this.legs.pop()?.destroy();
    while (this.legs.length < count) {
      const label = new MeasureLabel(LEG_LABEL_SIZE);
      this.labels.addChild(label.view);
      this.legs.push(label);
    }
  }
}

/** Where its distance goes: above an aura's top edge, since its token stands in its middle. */
function labelTarget({ measurement, aura }: Drawn): LabelTarget {
  return aura ? { beside: [aura.top] } : measureLabelTarget(measurement);
}
