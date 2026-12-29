import { barDimensions } from '../../../styles/designTokens';
import type { PartBox } from '../../utils/uiParts';
import { PANEL, panelButtonSize, panelRowHeight } from '../hud/panelSize';
import type { ResourceSlot } from './ResourceStack';
import { WHEEL_STEPPER } from './ResourceWheels';

/** Where the two buttons of one resource stand, by their middles, in the units of the resource's anchor. */
export interface StepperLayout {
  /** Diameter of both buttons. */
  readonly size: number;
  readonly minusX: number;
  readonly minusY: number;
  readonly plusX: number;
  readonly plusY: number;
}

/**
 * Where the +/- buttons of the resource in `slot` stand: a bar's at its two ends on the panel, a
 * wheel's on its outer side, away from the token. A mouse finds a wheel's + above its -; a finger's,
 * as tall as the wheel, stand side by side, - before +.
 */
export function stepperLayout(slot: ResourceSlot, finger: boolean): StepperLayout {
  const centerY = slot.top + slot.height / 2;
  const right = slot.left + slot.width;
  if (slot.kind === 'bar') {
    const size = panelButtonSize(finger);
    const reach = PANEL.buttonGap + size / 2;
    return { size, minusX: slot.left - reach, minusY: centerY, plusX: right + reach, plusY: centerY };
  }
  const size = finger ? panelButtonSize(true) : WHEEL_STEPPER.size;
  const near = WHEEL_STEPPER.gap + size / 2;
  const outward = slot.kind === 'wheel-left' ? slot.left - near : right + near;
  // One over the other on a small panel as tall as the wheel
  if (!finger) return { size, minusX: outward, minusY: centerY + (size + 0.3) / 2, plusX: outward, plusY: centerY - (size + 0.3) / 2 };
  const step = size + barDimensions.token.gap;
  return slot.kind === 'wheel-left'
    ? { size, minusX: outward - step, minusY: centerY, plusX: outward, plusY: centerY }
    : { size, minusX: outward, minusY: centerY, plusX: outward + step, plusY: centerY };
}

/** Around a wheel's - and + on their own small panel, in UI units. */
const CAPSULE_PADDING = 0.6;

/** The small panel the - and + of a wheel stand on. */
export function stepperCapsule({ size, minusX, minusY, plusY }: StepperLayout): PartBox {
  const half = size / 2 + CAPSULE_PADDING;
  return { x: minusX - half, y: plusY - half, width: 2 * half, height: minusY - plusY + 2 * half };
}

/** The point under a wheel and its - and + together, clear of the lower wheel of its side, in the units of its anchor. */
export function underWheel(slot: ResourceSlot, column: readonly ResourceSlot[]): { x: number; y: number } {
  const { x, y, width, height } = stepperCapsule(stepperLayout(slot, false));
  return {
    x: (Math.min(slot.left, x) + Math.max(slot.left + slot.width, x + width)) / 2,
    y: Math.max(y + height, ...column.filter(({ kind }) => kind === slot.kind).map((other) => other.top + other.height)),
  };
}

/** The band a finger's press on a bar is taken in, from `top` to `bottom`, in the units of the bar's anchor. */
export interface BarReach {
  readonly top: number;
  readonly bottom: number;
}

/** Where a finger's press counts as one on the bar in `slot`: its whole row on the panel, which is twice as tall as the bar. */
export function fingerBarReach(slot: ResourceSlot): BarReach {
  const room = (panelRowHeight(true) - slot.height) / 2;
  return { top: slot.top - room, bottom: slot.top + slot.height + room };
}
