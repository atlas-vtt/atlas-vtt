/** The most the height chip reaches past the token, in screen pixels: it keeps its size there. */
const CHIP_PIXELS = 80;

/**
 * How far around a token's middle its players' HUD may reach, in world units, whatever it shows: the name and
 * bars within its space, the wheels beside its ring, its height. More than it ever takes, so that nothing has to
 * be measured or remembered to tell a HUD that lies outside a frame.
 */
export function playersHudReach({ tokenSize, cell, ringScale, zoom }: { readonly tokenSize: number; readonly cell: number; readonly ringScale: number; readonly zoom: number }): number {
  return tokenSize * 0.75 * Math.max(1, ringScale) + cell * 1.25 + CHIP_PIXELS / zoom;
}
