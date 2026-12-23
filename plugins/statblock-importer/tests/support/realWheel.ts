import { cdp } from 'vitest/browser';

interface Protocol {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
}

/**
 * The wheel turned at a point of this frame, sent through the browser's own input (`Input.dispatchMouseEvent`), so what
 * lies there scrolls as it does for a reader; a `WheelEvent` made in script scrolls nothing. The runner shows this frame
 * scaled inside its own page, where the input lands.
 */
export async function realWheel(x: number, y: number, deltaY: number): Promise<void> {
  const host = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  await (cdp() as unknown as Protocol).send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: host.left + x * host.width / window.innerWidth,
    y: host.top + y * host.height / window.innerHeight,
    deltaX: 0,
    deltaY,
  });
}
