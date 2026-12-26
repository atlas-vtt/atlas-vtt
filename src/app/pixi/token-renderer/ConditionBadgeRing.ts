import { Container } from 'pixi.js';
import { MOTION_NORMAL_MS } from '../../utils/motion';
import { destroyTree } from '../utils/destroyTree';
import { ValueTransition } from '../utils/ValueTransition';
import { conditionPlaces, MOST_CONDITION_BADGES } from './conditionArc';
import { createConditionBadge, showBadgeCount, VALUE_PIP_LABEL, VALUE_PIP_REACH, type ConditionBadgeSpec } from './ConditionBadge';

import type { ActiveCondition } from '../../utils/activeConditions';
export type { ActiveCondition };

/** Which side of its badge a condition's number is on: to the left and a little up, where neither the next badge nor the bars of the token above lie over it. */
const PIP_ANGLE = -0.86 * Math.PI;
const OVERFLOW_COLOR = 0x4a4a54;
/** A new badge grows from this share of its size while it fades in. */
const ENTRANCE_SCALE = 0.5;

interface PlacedBadge {
  key: string;
  view: Container;
}

/**
 * Condition badges on the token's ring at its upper left (`conditionPlaces`), three at most; when there
 * are more, the last of them counts the rest ("+3"). Badges keep their size while conditions come and
 * go; only a new one animates in.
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

  /** `grown`: called once new badges have grown to their size. */
  constructor(private readonly grown: () => void = () => undefined) {}

  /**
   * Shows `conditions` on a ring `ringRadius` world units from the token centre, with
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

  private addBadge(spec: ConditionBadgeSpec, animate: boolean): Container {
    const view = createConditionBadge(spec);
    showBadgeCount(view, this.pixels);
    if (animate) {
      this.entering.add(view);
      this.entrance.jumpTo(0);
      this.entrance.animateTo(1, () => {
        this.entering.clear();
        this.grown();
      });
    }
    return view;
  }

  private layout(): void {
    const places = conditionPlaces(this.badges.length, this.ringRadius, this.scale);
    const progress = this.entrance.value;
    this.badges.forEach(({ view }, index) => {
      const { x, y } = places[index]!;
      view.position.set(x, y);
      view.getChildByLabel(VALUE_PIP_LABEL)?.position.set(Math.cos(PIP_ANGLE) * VALUE_PIP_REACH, Math.sin(PIP_ANGLE) * VALUE_PIP_REACH);
      const isEntering = this.entering.has(view);
      view.alpha = isEntering ? progress : 1;
      view.scale.set(this.scale * (isEntering ? ENTRANCE_SCALE + (1 - ENTRANCE_SCALE) * progress : 1));
    });
  }
}

type ConditionBadgeSpecWithId = ConditionBadgeSpec & { id: string };

/** The badges of `conditions`: one each, or the first ones and the count of the others. */
function stackOf(conditions: ActiveCondition[]): ConditionBadgeSpecWithId[] {
  if (conditions.length <= MOST_CONDITION_BADGES) return conditions;
  const named = conditions.slice(0, MOST_CONDITION_BADGES - 1);
  return [...named, { id: 'overflow', color: OVERFLOW_COLOR, glyph: { kind: 'text', text: `+${conditions.length - named.length}` } }];
}

function badgeKey(spec: ConditionBadgeSpecWithId): string {
  const glyph = spec.glyph.kind === 'icon' ? spec.glyph.icon : spec.glyph.text;
  return `${spec.id}|${spec.color}|${spec.glyph.kind}:${glyph}|${spec.value ?? ''}`;
}
