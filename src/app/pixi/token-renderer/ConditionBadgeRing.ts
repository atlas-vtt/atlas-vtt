import { Container } from 'pixi.js';
import type { Point } from '../../types/visionTypes';
import { MOTION_NORMAL_MS } from '../../utils/motion';
import { destroyTree } from '../utils/destroyTree';
import { ValueTransition } from '../utils/ValueTransition';
import { CONDITION_BADGE_REACH, createConditionBadge, showBadgeCount, VALUE_PIP_LABEL, VALUE_PIP_REACH, type ConditionBadgeSpec } from './ConditionBadge';

import type { ActiveCondition } from '../../utils/activeConditions';
export type { ActiveCondition };

/** With more conditions than this the last badge counts those that have none. */
const MOST_BADGES = 3;
/** From one badge's middle to the next one's where there is room, in UI units: they lie over one another a little, as a stack does. */
const BADGE_PITCH = 1.4 * CONDITION_BADGE_REACH;
/**
 * How far inside the ring's middle the badges' own are, in UI units, along the upper and the left edge of the
 * token's cell: they end with the cell, where another token's bars may stand.
 */
const INWARD = CONDITION_BADGE_REACH - 2.25;
/**
 * The rotate handle at the top and the resize handle on the left, between which the badges lie: how far inside
 * the ring's middle theirs is, and the most one takes, in UI units, on a token as small on screen as may still
 * have them on its edge. They only show once the token is selected, and no badge moves for them.
 */
const HANDLE = { inward: 2, reach: 12.4 } as const;
/** From the token's middle line to the badge beside a handle, in UI units. */
const BESIDE_HANDLE = Math.sqrt((CONDITION_BADGE_REACH + HANDLE.reach) ** 2 - (INWARD - HANDLE.inward) ** 2);
/** How far a lone badge is drawn in from the corner onto the ring, as a share of the pitch. */
const LONE_INWARD = 0.4;
const OVERFLOW_COLOR = 0x4a4a54;
/** A new badge grows from this share of its size while it fades in. */
const ENTRANCE_SCALE = 0.5;

interface PlacedBadge {
  key: string;
  view: Container;
}

/**
 * Condition badges in the upper left corner of the token, a stack of at most three round it; when
 * there are more, the last of them counts the rest ("+3"). Badges keep their size while conditions
 * come and go; only a new one animates in.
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
   * Shows `conditions` on a token whose ring is `ringRadius` world units from its centre, with
   * badges `scale` world units per UI unit. New badges animate in when `animate`.
   */
  update(conditions: ActiveCondition[], ringRadius: number, scale: number, animate: boolean): void {
    this.ringRadius = ringRadius;
    this.scale = scale;
    const shown = stackOf(conditions);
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
    // Each lies over the one before it, also where that came later
    for (const { view } of this.badges) this.container.addChild(view);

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

  /** Where each of `count` badges stands: the first beside the rotate handle, the last beside the resize handle, a third between them in the corner. */
  private places(count: number): Point[] {
    const edge = this.ringRadius - INWARD * this.scale;
    const pitch = Math.max(0, Math.min(BADGE_PITCH * this.scale, edge - BESIDE_HANDLE * this.scale));
    if (count === 1) return [{ x: LONE_INWARD * pitch - edge, y: LONE_INWARD * pitch - edge }];
    const ends = [{ x: pitch - edge, y: -edge }, { x: -edge, y: pitch - edge }] as const;
    return count === 2 ? [...ends] : [ends[0], { x: -edge, y: -edge }, ends[1]];
  }

  private addBadge(spec: ConditionBadgeSpec, animate: boolean): Container {
    const view = createConditionBadge(spec);
    showBadgeCount(view, this.pixels);
    if (animate) {
      this.entering.add(view);
      this.entrance.jumpTo(0);
      this.entrance.animateTo(1, () => this.entering.clear());
    }
    return view;
  }

  /** First condition nearest the top, the rest following towards the left. */
  private layout(): void {
    const places = this.places(this.badges.length);
    const progress = this.entrance.value;
    this.badges.forEach(({ view }, index) => {
      const { x, y } = places[index]!;
      view.position.set(x, y);
      view.getChildByLabel(VALUE_PIP_LABEL)?.position.set(-VALUE_PIP_REACH * Math.SQRT1_2, -VALUE_PIP_REACH * Math.SQRT1_2);
      const isEntering = this.entering.has(view);
      view.alpha = isEntering ? progress : 1;
      view.scale.set(this.scale * (isEntering ? ENTRANCE_SCALE + (1 - ENTRANCE_SCALE) * progress : 1));
    });
  }
}

type ConditionBadgeSpecWithId = ConditionBadgeSpec & { id: string };

/** The badges of `conditions`: one each, or the first ones and the count of the others. */
function stackOf(conditions: ActiveCondition[]): ConditionBadgeSpecWithId[] {
  if (conditions.length <= MOST_BADGES) return conditions;
  const named = conditions.slice(0, MOST_BADGES - 1);
  return [...named, { id: 'overflow', color: OVERFLOW_COLOR, glyph: { kind: 'text', text: `+${conditions.length - named.length}` } }];
}

function badgeKey(spec: ConditionBadgeSpecWithId): string {
  const glyph = spec.glyph.kind === 'icon' ? spec.glyph.icon : spec.glyph.text;
  return `${spec.id}|${spec.color}|${spec.glyph.kind}:${glyph}|${spec.value ?? ''}`;
}
