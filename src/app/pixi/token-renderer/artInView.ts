import type { TokenBoxes } from './tokenBoxes';
import type { TokenGroupContainer } from './types';

/**
 * A token's moving art (a video, an animated image) costs frames only while the token is in view:
 * its hold hears whenever the token comes into view or leaves it. A token made out of view is not
 * heard of until it comes into view, so whoever makes a token's sprite calls the returned function
 * once the token is filed.
 */
export function artFollowsView(boxes: TokenBoxes, sprite: (tokenId: string) => TokenGroupContainer | null): (tokenId: string) => void {
  boxes.watch((tokenId, shown) => sprite(tokenId)?.artHold.setSeen(shown));
  return (tokenId) => sprite(tokenId)?.artHold.setSeen(boxes.shows(tokenId));
}
