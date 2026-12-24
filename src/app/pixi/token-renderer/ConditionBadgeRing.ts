import { Container } from 'pixi.js';
import { MOTION_NORMAL_MS } from '../../utils/motion';
import { destroyTree } from '../utils/destroyTree';
import { ValueTransition } from '../utils/ValueTransition';
import { CONDITION_BADGE_REACH, createConditionBadge, showBadgeCount, VALUE_PIP_LABEL, VALUE_PIP_REACH, type ConditionBadgeSpec } from './ConditionBadge';

import type { ActiveCondition } from '../../utils/activeConditions';
export type { ActiveCondition };

/** The badges fan out around the token's upper left, clear of the instance number at the upper right. */
const ARC_CENTRE = -0.75 * Math.PI;
/** Half the quarter between the rotate handle at the top and the resize handle on the left. */
const HALF_ARC = Math.PI / 4;
const LEFT = -Math.PI;
/** More of them go on below the resize handle, down to where the nameplate lies: this far below the token's middle, in its radii. */
const LOWEST = 0.62;
/** Distance between the centres of neighbouring badges, in UI units. */
const BADGE_PITCH = 2 * CONDITION_BADGE_REACH + 0.5;
/** Between the centres of a badge and of a handle beside it, in UI units: the handles only show once the token is selected, and no badge moves for them. */
const HANDLE_PITCH = CONDITION_BADGE_REACH + 12 + 1;
/** How far outside the ring's middle the badges stand, in UI units. */
const OUTWARD = 4.5;
const MAX_SLOTS = 6;
const OVERFLOW_COLOR = 0x4a4a54;
/** A new badge grows from this share of its size while it fades in. */
const ENTRANCE_SCALE = 0.5;

interface PlacedBadge {
  key: string;
  view: Container;
}

/**
 * Condition badges sitting on the token's ring. As many as fit in the arc are shown;
 * when there are more, the last slot counts the rest ("+3"). Badges keep their size
 * and position while conditions come and go; only a new one animates in.
 */
export class ConditionBadgeRing {
  readonly container = new Container({ eventMode: 'none', interactiveChildren: false });
  private badges: PlacedBadge[] = [];
  private entering = new Set<Container>();
  private entrance = new ValueTransition(1, MOTION_NORMAL_MS, () => this.layout());
  private ringRadius = 0;
  private scale = 1;
  private hasRendered = false;
  private pixels = 1;

  /**
   * Shows `conditions` on a ring `ringRadius` world units from the token centre, with
   * badges `scale` world units per UI unit. New badges animate in when `animate`.
   */
  update(conditions: ActiveCondition[], ringRadius: number, scale: number, animate: boolean): void {
    this.ringRadius = ringRadius;
    this.scale = scale;
    const shown = this.fitToArc(conditions);
    const previous = new Map(this.badges.map((badge) => [badge.key, badge.view]));

    this.badges = shown.map((spec) => {
      const key = badgeKey(spec);
      const existing = previous.get(key);
      previous.delete(key);
      return { key, view: existing ?? this.addBadge(spec, animate && this.hasRendered) };
    });
    for (const stale of previous.values()) {
      this.entering.delete(stale);
      destroyTree(stale);
    }

    this.hasRendered = true;
    this.container.visible = shown.length > 0;
    this.layout();
  }

  /** Follows the zoom: a badge is drawn at `pixels` screen pixels to the UI unit. */
  setPixels(pixels: number): void {
    this.pixels = pixels;
    for (const { view } of this.badges) showBadgeCount(view, pixels);
  }

  destroy(): void {
    this.entrance.cancel();
    this.entering.clear();
    this.badges = [];
    destroyTree(this.container);
  }

  /** The angles that hold a badge each, the first next to the top; the last counts those that find no room. */
  private slots(count: number): number[] {
    const out = this.ringRadius + OUTWARD * this.scale;
    if (out <= 0) return [ARC_CENTRE];
    const angleOf = (units: number): number => 2 * Math.asin(Math.min(1, (units * this.scale) / (2 * out)));
    const step = angleOf(BADGE_PITCH);
    const clear = angleOf(HANDLE_PITCH);
    const above = Math.max(1, Math.floor((2 * (HALF_ARC - clear)) / step + 1e-6) + 1);
    const upper = Math.min(count, above);
    const angles = Array.from({ length: upper }, (_, i) => ARC_CENTRE + ((upper - 1) / 2 - i) * step);
    for (let angle = LEFT - clear; angles.length < count && Math.sin(angle) <= LOWEST; angle -= step) angles.push(angle);
    return angles.slice(0, MAX_SLOTS);
  }

  private fitToArc(conditions: ActiveCondition[]): ConditionBadgeSpecWithId[] {
    const slots = this.slots(conditions.length).length;
    if (conditions.length <= slots) return conditions;
    const visible = conditions.slice(0, slots - 1);
    const hidden = conditions.length - visible.length;
    return [...visible, { id: 'overflow', color: OVERFLOW_COLOR, glyph: { kind: 'text', text: `+${hidden}` } }];
  }

  private addBadge(spec: ConditionBadgeSpec, animate: boolean): Container {
    const view = createConditionBadge(spec);
    showBadgeCount(view, this.pixels);
    this.container.addChild(view);
    if (animate) {
      this.entering.add(view);
      this.entrance.jumpTo(0);
      this.entrance.animateTo(1, () => this.entering.clear());
    }
    return view;
  }

  /** First condition nearest the top, the rest following down the token's left. */
  private layout(): void {
    const angles = this.slots(this.badges.length);
    const progress = this.entrance.value;
    this.badges.forEach(({ view }, index) => {
      const angle = angles[index] ?? ARC_CENTRE;
      // A little outside the ring's middle, where more of the art stays free and the handles beside them do
      const out = this.ringRadius + OUTWARD * this.scale;
      view.position.set(Math.cos(angle) * out, Math.sin(angle) * out);
      view.getChildByLabel(VALUE_PIP_LABEL)?.position.set(Math.cos(angle) * VALUE_PIP_REACH, Math.sin(angle) * VALUE_PIP_REACH);
      const isEntering = this.entering.has(view);
      view.alpha = isEntering ? progress : 1;
      view.scale.set(this.scale * (isEntering ? ENTRANCE_SCALE + (1 - ENTRANCE_SCALE) * progress : 1));
    });
  }
}

type ConditionBadgeSpecWithId = ConditionBadgeSpec & { id: string };

function badgeKey(spec: ConditionBadgeSpecWithId): string {
  const glyph = spec.glyph.kind === 'icon' ? spec.glyph.icon : spec.glyph.text;
  return `${spec.id}|${spec.color}|${spec.glyph.kind}:${glyph}|${spec.value ?? ''}`;
}
