/** The most the height chip reaches to a side, in screen pixels: it keeps its size there, and a map may name its distances in some sixty characters. */
const CHIP_PIXELS = 280;

/**
 * How far around a token's middle its players' HUD may reach, in world units, whatever it shows: the name and
 * bars within its space, the wheels beside its ring, its height where it is `raised` off the floor. More than it ever takes, so that nothing has to
 * be measured or remembered to tell a HUD that lies outside a frame.
 */
export function playersHudReach({ tokenSize, cell, ringScale, zoom, raised }: { readonly tokenSize: number; readonly cell: number; readonly ringScale: number; readonly zoom: number; readonly raised: boolean }): number {
  return tokenSize * 0.75 * Math.max(1, ringScale) + cell * 1.25 + (raised ? CHIP_PIXELS / zoom : 0);
}
