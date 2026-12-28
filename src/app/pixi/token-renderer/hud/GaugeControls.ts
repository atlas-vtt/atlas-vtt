import { Container, Graphics, Rectangle, type FederatedPointerEvent } from 'pixi.js';
import type { ResourceDefinition, ResourceValue } from '../../../resources/resourceTypes';
import { MapButton } from '../../MapButton';
import { ResourceBarHitArea } from '../../ResourceBarHitArea';
import { actsOnPress } from '../../input/pressTargets';
import { canvasBadgeColors } from '../../utils/canvasBadgeColors';
import { destroyTree } from '../../utils/destroyTree';
import { HandleHitArea } from '../../utils/handleHitArea';
import { drawRaised, UI_HAIRLINE, type PartBox } from '../../utils/uiParts';
import { colorNumber, gaugeTone } from '../resources/gaugeLook';
import type { ResourceSlot } from '../resources/ResourceStack';
import { fingerBarReach, stepperCapsule, stepperLayout, underWheel, type StepperLayout } from '../resources/stepperLayout';
import { HintChip } from './HintChip';
import { HoverPlace } from './HoverPlace';
import type { HudAnchors } from './hudParts';
import { panelButtonSize } from './panelSize';

/** The well of a wheel's - or +, as a share of the place it is pressed in. */
const STEPPER_WELL = 0.88;
/** How wide and tall the place a wheel's - or + is taken in is, in UI units. */
const STEPPER_REACH = 10.8;
/** How long the pointer rests on a gauge before it is named. */
const NAME_DWELL_MS = 180;

/** One less or one more of a resource, and the button that says so. */
export interface GaugeStep {
  readonly resource: string;
  readonly by: 1 | -1;
  readonly button: MapButton;
}

/** The click overlay and the +/- buttons of one resource. */
interface GaugeControl {
  readonly resource: string;
  hit: ResourceBarHitArea;
  minus: MapButton;
  plus: MapButton;
  /** The gauge and its buttons under the pointer. */
  place: HoverPlace;
  capsule: Graphics | null;
}

/** What of a resource its gauge is made and named by. */
export type GaugeOf = Pick<ResourceDefinition, 'key' | 'color'>;
export type GaugeName = Pick<ResourceDefinition, 'name' | 'color' | 'direction'> & { readonly value: ResourceValue };

/** The token whose gauges these are, and what a press on one does. */
export interface GaugeControlsHost {
  /** Where its resources are drawn, where they hang from, and the panel they lie on (`TokenUIRenderer`). */
  slots(): readonly ResourceSlot[];
  anchors(): HudAnchors | null;
  panel(): { readonly box: PartBox } | null;
  /** Whether the buttons are a finger's: larger, and laid out to fit (`stepperLayout`). */
  finger(): boolean;
  /** Screen pixels per world unit, and the width of the view on screen. */
  zoom(): number;
  viewWidth(): number;
  /** What the gauge under the pointer is named; null for nothing. */
  nameOf(key: string): GaugeName | null;
  /** A - or + was pressed. */
  stepped(step: GaugeStep, event: FederatedPointerEvent): void;
  /** A gauge itself was pressed; null where that does nothing, and the gauge then promises nothing to the pointer. */
  readonly pressed: ((slot: ResourceSlot, hit: ResourceBarHitArea, event: FederatedPointerEvent) => void) | null;
  /** The panel was pressed where no control is. */
  grounded(event: FederatedPointerEvent): void;
  /** Whether the panel and its gauges take the pointer at a point on the screen; without it they do everywhere, whatever lies under them. */
  covers?(global: { readonly x: number; readonly y: number }): boolean;
}

/**
 * The - and + of a token's gauges, the light on the one under the pointer and its name, in the token UI's
 * own anchors: below the token for bars, `wheelAnchor` and its mirror on the left for wheels.
 */
export class GaugeControls {
  readonly below = new Container();
  readonly beside = new Container();
  readonly leftOf = new Container();
  /** Takes the presses on the panel that no control takes. */
  private readonly ground = new Container({ label: 'hudGround', eventMode: 'static', cursor: 'default' });
  /** Controls per resource key, created when the resource first shows and reused after. */
  private readonly controls = new Map<string, GaugeControl>();
  private readonly buttons: MapButton[] = [];
  /** The press handler each control has now. */
  private readonly presses = new Map<Container, (event: FederatedPointerEvent) => void>();
  /** Names the gauge under the pointer. */
  private readonly hint = new HintChip();
  private hintTimer: number | null = null;
  /** The gauge named, or about to be. */
  private named: { readonly key: string; readonly hit: ResourceBarHitArea } | null = null;

  constructor(private readonly host: GaugeControlsHost) {
    this.below.addChild(actsOnPress(this.ground));
    this.ground.on('pointerdown', (e) => host.grounded(e));
  }

  /** A bar's controls hang from the token's bottom edge, a wheel's from the anchor of its side. */
  anchorOf(slot: ResourceSlot): Container {
    return { bar: this.below, wheel: this.beside, 'wheel-left': this.leftOf }[slot.kind];
  }

  /** Puts the anchors where the token UI has its own, and says how far its panel is there, 0 to 1; null without one. */
  followAnchors(): number | null {
    const anchors = this.host.anchors();
    if (!anchors) return null;
    this.below.position.copyFrom(anchors.below);
    this.beside.position.copyFrom(anchors.right);
    this.leftOf.position.copyFrom(anchors.left);
    this.beside.scale.set(anchors.wheelScale);
    this.leftOf.scale.set(anchors.wheelScale);
    return anchors.open;
  }

  /** Lays the controls of `gauges`, in the order they show, out on the resources as they are drawn now. */
  layOut(gauges: readonly GaugeOf[]): void {
    const panel = this.host.panel();
    this.ground.visible = panel !== null;
    this.ground.hitArea = panel && this.reachOf(this.ground, new Rectangle(panel.box.x, panel.box.y, panel.box.width, panel.box.height));
    for (const control of this.controls.values()) this.hideControl(control, true);
    const slots = this.host.slots();
    for (const gauge of gauges) {
      const slot = slots.find((candidate) => candidate.key === gauge.key);
      if (slot) this.bind(this.controlFor(gauge, slot.kind === 'bar'), slot, stepperLayout(slot, this.host.finger()));
    }
    for (const { hit } of this.controls.values()) if (!hit.visible) hit.hide();
    // Pressed again and again, its number goes along
    if (this.named && this.hintTimer === null) this.showHint(this.named.hit, this.named.key);
  }

  /** The buttons there are to press now. */
  steps(): GaugeStep[] {
    return [...this.controls.values()].flatMap(({ resource, minus, plus }) => ([[minus, -1], [plus, 1]] as const).filter(([button]) => button.visible).map(([button, by]) => ({ resource, by, button })));
  }

  /** No token has them any more. */
  hide(): void {
    this.dropHint();
    for (const control of this.controls.values()) this.hideControl(control);
    // Hidden under the pointer, a button never hears it leave
    for (const button of this.buttons) {
      button.setEmphasised(false);
      button.setPressed(false);
    }
    this.resetPlaces();
  }

  /** Puts the gauges back as they stand without a pointer. */
  resetPlaces(): void {
    for (const { place } of this.controls.values()) place.reset();
  }

  /** Paints the shown buttons in the theme's colours. */
  paint(): void {
    for (const button of this.buttons) button.paint();
  }

  /** The containers the anchors are in destroy the rest. */
  destroy(): void {
    this.dropHint();
    if (!this.hint.view.parent) this.hint.destroy();
    for (const { place } of this.controls.values()) place.destroy();
    for (const button of this.buttons) button.removeAllListeners();
    for (const anchor of [this.below, this.beside, this.leftOf]) if (!anchor.parent) destroyTree(anchor);
  }

  /** `area` of a `part`, less where the host leaves the pointer to what lies under it. */
  private reachOf(part: Container, area: { contains(x: number, y: number): boolean }): { contains(x: number, y: number): boolean } {
    return this.host.covers ? { contains: (x, y) => area.contains(x, y) && this.host.covers?.(part.toGlobal({ x, y })) === true } : area;
  }

  private createButton(glyph: 'plus' | 'minus'): MapButton {
    const radius = panelButtonSize(false) / 2;
    // Its press changes the value at once: a finger's is a tap's, so one that is the first of a pinch changes nothing
    const button = actsOnPress(new MapButton(glyph, radius, { onPanel: true })).followPointer();
    // A finger takes the button as far out as a finger needs, however small the map draws it
    button.hitArea = new HandleHitArea(button, radius);
    button.eventMode = 'static';
    button.cursor = 'pointer';
    this.buttons.push(button);
    return button;
  }

  /** What a press on a control does until it is laid out anew. */
  private onPress(part: Container, act: (event: FederatedPointerEvent) => void): void {
    this.presses.set(part, act);
    part.on('pointerdown', act);
  }

  /** The controls of a gauge; created once per resource and shape, since the GM may move one from a bar to a wheel. */
  private controlFor({ key: resource, color }: GaugeOf, bar: boolean): GaugeControl {
    const key = `${resource}|${color}|${bar}`;
    let control = this.controls.get(key);
    if (!control) {
      const hit = actsOnPress(new ResourceBarHitArea(colorNumber(color)));
      const [minus, plus] = [this.createButton('minus'), this.createButton('plus')];
      // A wheel's two stand on a small panel of their own
      const capsule = bar ? null : new Graphics({ label: 'wheelSteppers', eventMode: 'static' });
      capsule?.on('pointerdown', (e) => this.host.grounded(e));
      // The gauge and its buttons are one place: on any of them the gauge stays lit and named. A bar's buttons stand on the panel, a wheel's come and go
      const place = new HoverPlace(capsule ? [capsule, minus, plus] : [], (shown, leaving) => {
        hit.setHovered(shown);
        if (!shown) return this.dropHint(resource);
        for (const { place: other } of this.controls.values()) if (other !== place) other.reset();
        // A gauge only brushed is not named
        if (!leaving) this.nameSoon(hit, resource);
        else if (this.hintTimer !== null) this.dropHint(resource);
      });
      for (const part of [hit, minus, plus, ...(capsule ? [capsule] : [])]) place.follow(part);
      hit.on('pointerdown', () => this.dropHint(resource));
      control = { resource, hit, minus, plus, place, capsule };
      this.controls.set(key, control);
    }
    return control;
  }

  /** Shows one resource's +/- buttons beside it and its overlay on top of it. */
  private bind({ hit, minus, plus, capsule }: GaugeControl, slot: ResourceSlot, layout: StepperLayout): void {
    // Reordering the collection's resources can move one between bar and wheel, so the anchor is chosen here
    const anchor = this.anchorOf(slot);
    const finger = this.host.finger();
    if (capsule) {
      anchor.addChild(capsule);
      const box = stepperCapsule(layout);
      drawRaised(capsule.clear(), box, { corner: box.width / 2 });
      // A hairline says where one ends and the other begins
      capsule.rect(box.x + box.width / 4, slot.top + slot.height / 2 - UI_HAIRLINE / 2, box.width / 2, UI_HAIRLINE).fill({ color: canvasBadgeColors().stroke, alpha: 0.3 });
      capsule.visible = !finger;
    }
    anchor.addChild(hit, minus, plus);
    const positions = [[minus, -1, layout.minusX, layout.minusY], [plus, 1, layout.plusX, layout.plusY]] as const;
    for (const [button, by, x, y] of positions) {
      // A finger has no way to point at a wheel: it presses the wheel, and finds - and + in what that opens
      button.visible = capsule === null || !finger;
      // On a wheel's narrow panel its well leaves an edge, so the two read as two
      button.setRadius((layout.size / 2) * (capsule ? STEPPER_WELL : 1));
      if (button.hitArea instanceof HandleHitArea) button.hitArea.radius = layout.size / 2;
      // A wheel's two are close: each is taken from where they meet outward, to 24 screen pixels
      if (capsule) button.hitArea = new Rectangle(-STEPPER_REACH / 2, by > 0 ? layout.size / 2 - STEPPER_REACH : -layout.size / 2, STEPPER_REACH, STEPPER_REACH);
      button.position.set(x, y);
      this.onPress(button, (e) => this.host.stepped({ resource: slot.key, by, button }, e));
    }
    // A bar is half as tall as a finger needs: its overlay takes its whole row
    hit.layout(slot, finger && slot.kind === 'bar' ? fingerBarReach(slot) : null);
    if (this.host.covers) hit.hitArea = this.reachOf(hit, hit.hitArea ?? new Rectangle(slot.left, slot.top, slot.width, slot.height));
    const { pressed } = this.host;
    hit.cursor = pressed ? 'pointer' : 'default';
    this.onPress(hit, (e) => (pressed ? pressed(slot, hit, e) : this.host.grounded(e)));
  }

  /** `relaid`: it is about to be laid out anew under the same pointer, whose light it keeps. */
  private hideControl({ hit, minus, plus, capsule }: GaugeControl, relaid = false): void {
    if (capsule) capsule.visible = false;
    for (const part of [hit, minus, plus]) {
      const act = this.presses.get(part);
      if (act) part.off('pointerdown', act);
      this.presses.delete(part);
    }
    minus.visible = false;
    plus.visible = false;
    if (relaid) hit.visible = false;
    else hit.hide();
  }

  /** Names the gauge `hit` lies on once the pointer rests on it: a wheel shows a number, not what it counts. */
  private nameSoon(hit: ResourceBarHitArea, key: string): void {
    if (this.named?.key === key) return;
    this.dropHint();
    this.named = { key, hit };
    this.hintTimer = window.setTimeout(() => {
      this.hintTimer = null;
      this.showHint(hit, key);
    }, NAME_DWELL_MS);
  }

  /** Takes the name away, or only `key`'s where another's came since. */
  private dropHint(key?: string): void {
    if (key !== undefined && key !== this.named?.key) return;
    this.named = null;
    if (this.hintTimer !== null) window.clearTimeout(this.hintTimer);
    this.hintTimer = null;
    this.hint.write('');
  }

  private showHint(hit: ResourceBarHitArea, key: string): void {
    const slots = this.host.slots();
    const slot = slots.find((candidate) => candidate.key === key);
    const gauge = this.host.nameOf(key);
    if (!slot || !gauge || !hit.parent) return;
    // A bar has its numbers in it; an arrow marks what fills up as it is used
    const range = slot.kind === 'bar' ? '' : `  ${gauge.value.current} / ${gauge.value.max}`;
    this.hint.write(`${gauge.name}${range}${gauge.direction === 'fills' ? ' \u2191' : ''}`, gaugeTone(colorNumber(gauge.color)));
    hit.parent.addChild(this.hint.view);
    const panel = this.host.panel();
    const { x, y } = slot.kind === 'bar' && panel ? { x: slot.left + slot.width / 2, y: panel.box.y + panel.box.height } : underWheel(slot, slots);
    this.hint.place(x, y, 1 / (this.host.zoom() * hit.parent.scale.x));
    this.hint.keepWithin(this.host.viewWidth());
  }
}
