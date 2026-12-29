/** What the view keeps free for its toolbars above and below, in screen pixels. */
const MARGIN = 60;

/** How far a token's panel reaches from the token's middle, in world units: down where it hangs under it, up where it stands over it. */
export interface PanelReach {
  readonly down: number;
  readonly up: number;
}

/** What a view shows of the map, from top to bottom, and its screen pixels to a world unit. */
export interface ViewHeight {
  readonly top: number;
  readonly bottom: number;
  readonly zoom: number;
}

/**
 * Whether the panel of a token at `y` stands over it: only where the view ends too soon under it, and
 * has the room above. Asked once, as the panel opens. It is looked for under its token, so nothing else,
 * neither the tokens around nor the zoom, may move it.
 */
export function standsOver(y: number, { down, up }: PanelReach, { top, bottom, zoom }: ViewHeight): boolean {
  const margin = MARGIN / zoom;
  return y + down > bottom - margin && y - up >= top + margin;
}
