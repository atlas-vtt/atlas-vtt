import { barDimensions } from '../../../styles/designTokens';
import { CONDITION_BADGE_RADIUS } from '../ConditionBadge';
import { getTokenRingCenterRadius } from '../tokenRingMetrics';
import { computeTokenStrokeWidth, RESIZE_HANDLE_SIZE, tokenUIScale } from '../tokenSizing';

/** What the wheels of a token must stand clear of, and how large its UI is drawn. */
export interface WheelAnchorInput {
  /** Sprite diameter of the token, in world units. */
  spriteSize: number;
  gridSize: number;
  /** The ring's size setting, which moves the resize buttons. */
  ringScale: number;
  /** World units per UI unit of the bars, nameplate and wheels: resting, selected or in between. */
  uiScale: number;
  /** Where the lowest shown bar ends below the token's bottom edge, in UI units; 0 without bars. */
  barsBottom: number;
  /** Half the nameplate's width, in UI units; 0 without a nameplate. */
  nameplateHalfWidth: number;
  /** The selected token's panel, in UI units below the token's bottom edge, and how far it is there (0 to 1); null without one. */
  panel: { top: number; bottom: number; halfWidth: number; share: number } | null;
}

/**
 * Where a token's right wheels hang from, in world units from the token's centre; the left
 * wheels hang from its mirror, `-x`. Each side's wheels form one column (`wheelSlot`). At rest its
 * inner edge lies just outside everything beside the token (the resize button and the condition
 * badges on the ring, the bars and the nameplate), centred on the span from the token's top edge to
 * the bottom of its bars. Beside the selected token's panel it is centred on the panel: the token
 * and the neighbours on its row stay in sight. The wheels and their controls both place themselves
 * from it, so they cannot drift apart.
 */
export function wheelAnchor({ spriteSize, gridSize, ringScale, uiScale, barsBottom, nameplateHalfWidth, panel }: WheelAnchorInput): { x: number; y: number } {
  const ringRadius = getTokenRingCenterRadius(spriteSize * ringScale, computeTokenStrokeWidth(gridSize), ringScale);
  const onRing = ringRadius + Math.max(RESIZE_HANDLE_SIZE / 2, CONDITION_BADGE_RADIUS + 1) * tokenUIScale(spriteSize);
  const bars = barsBottom > 0 ? barDimensions.token.width / 2 : 0;
  const rest = {
    x: Math.max(onRing, Math.max(bars, nameplateHalfWidth) * uiScale),
    // Midway between the token's top edge, -spriteSize / 2, and its bars' bottom, spriteSize / 2 + barsBottom * uiScale
    y: (barsBottom * uiScale) / 2,
  };
  if (!panel) return rest;
  const beside = { x: panel.halfWidth * uiScale, y: spriteSize / 2 + ((panel.top + panel.bottom) / 2) * uiScale };
  return { x: rest.x + (beside.x - rest.x) * panel.share, y: rest.y + (beside.y - rest.y) * panel.share };
}
