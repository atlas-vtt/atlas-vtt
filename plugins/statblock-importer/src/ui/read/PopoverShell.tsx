import React, { useLayoutEffect, useRef } from 'react';
import { unionAll, type Rect } from '../../geometry/rect';
import { cropVisible, NO_CROP, type CropInsets } from '../../read/pageCrop';
import type { PageSize } from './placed';
import { useInsideView } from './useInsideView';
import { animatePopoverEnter, animatePopoverExit, type PopoverPlacement } from './popoverMotion';

/** Below this share of the page's height a popover stands above its text rather than under it. */
const LOW = 0.8;

/** Where a popover stands: under the text it is about, or above it near the visible page's foot. */
function placementOf(rects: readonly Rect[], page: PageSize, crop: CropInsets = NO_CROP): { readonly style: React.CSSProperties; readonly side: PopoverPlacement } {
  const box = unionAll(rects) ?? [0, 0, 0, 0];
  const visible = cropVisible(crop);
  const vWidth = Math.max(1, page.width * visible.width);
  const vHeight = Math.max(1, page.height * visible.height);
  const x0 = box[0] - crop.left * page.width;
  const y0 = box[1] - crop.top * page.height;
  const y1 = box[3] - crop.top * page.height;
  const share = (value: number, of: number): string => `${(value / of) * 100}%`;
  const below = y1 / vHeight < LOW;
  return below
    ? { style: { left: share(x0, vWidth), top: share(y1, vHeight) }, side: 'below' }
    : { style: { left: share(x0, vWidth), bottom: share(vHeight - y0, vHeight) }, side: 'above' };
}

export interface PopoverShellProps {
  readonly rects: readonly Rect[];
  readonly page: PageSize;
  readonly crop: CropInsets;
  readonly label: string;
  readonly exiting?: boolean;
  readonly onExited?: () => void;
  readonly children: React.ReactNode;
}

/**
 * Outer anchor measured by `useInsideView` (untransformed so entrance scaling never skews frame-0 placement)
 * wrapping the compositor-animated surface. On exit it becomes inert and click-through on frame 0.
 */
export function PopoverShell({ rects, page, crop, label, exiting = false, onExited, children }: PopoverShellProps): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const enterAnim = useRef<Animation | null>(null);
  const exitAnim = useRef<Animation | null>(null);
  const placement = placementOf(rects, page, crop);
  const sideRef = useRef(placement.side);
  sideRef.current = placement.side;
  const exitingRef = useRef(exiting);
  exitingRef.current = exiting;
  const exitedRef = useRef(onExited);
  exitedRef.current = onExited;
  useInsideView(box, !exiting);

  useLayoutEffect(() => {
    const element = surface.current;
    if (!element || exitingRef.current) return undefined;
    const animation = animatePopoverEnter(element, sideRef.current);
    enterAnim.current = animation;
    if (animation) {
      animation.onfinish = () => {
        if (enterAnim.current === animation) enterAnim.current = null;
      };
    }
    return () => {
      if (enterAnim.current === animation) enterAnim.current = null;
      if (animation) {
        animation.onfinish = null;
        animation.cancel();
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!exiting) return undefined;
    const root = box.current;
    const active = root?.ownerDocument.activeElement as HTMLElement | null;
    // Drop focus immediately on frame 0 so `useFocusKept` restores focus to the spread before exit completes.
    if (root && active && root.contains(active)) active.blur?.();
    const element = surface.current;
    if (!element) {
      exitedRef.current?.();
      return undefined;
    }
    let animation: Animation | null = null;
    animation = animatePopoverExit(element, sideRef.current, enterAnim.current, () => {
      if (animation && exitAnim.current === animation) exitAnim.current = null;
      exitedRef.current?.();
    });
    enterAnim.current = null;
    exitAnim.current = animation;
    return () => {
      if (exitAnim.current === animation) exitAnim.current = null;
      if (animation) {
        animation.onfinish = null;
        animation.cancel();
      }
    };
  }, [exiting]);

  return (
    <div
      ref={box}
      className="asi-reader-popover"
      style={placement.style}
      data-placement={placement.side}
      data-exiting={exiting || undefined}
      role={exiting ? undefined : 'dialog'}
      aria-label={exiting ? undefined : label}
      aria-hidden={exiting || undefined}
      inert={exiting}
    >
      <div ref={surface} className="asi-reader-popover__surface">
        {children}
      </div>
    </div>
  );
}
