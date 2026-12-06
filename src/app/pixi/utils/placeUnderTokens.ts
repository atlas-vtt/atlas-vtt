import type { Container } from 'pixi.js';

/** The label of the layer the tokens are drawn in (`TokenRenderer`). */
const TOKEN_LAYER = 'tokenContainer';

/**
 * Puts `layer` among `parent`'s children right under the tokens, and so above the map, the liquids
 * and the grid, which are put in beneath whatever is there. Layers of one zIndex lie in the order
 * of the children, so this is where the lighting lights the layer like the floor and tokens cover
 * it. Without a token layer (a view that draws none) it goes on top of what is there.
 */
export function placeUnderTokens(parent: Container, layer: Container): void {
  const tokens = parent.children.findIndex((child) => child.label === TOKEN_LAYER);
  if (tokens >= 0) parent.addChildAt(layer, tokens);
  else parent.addChild(layer);
}
