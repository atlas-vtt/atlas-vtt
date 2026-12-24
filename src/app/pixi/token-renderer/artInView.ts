import { setTokenLookSeen } from './tokenArtwork';
import type { TokenBoxes } from './tokenBoxes';
import type { TokenGroupContainer } from './types';

/**
 * What moves of a token (its art, its ring, its effects: videos and animated images) costs frames only while the token
 * is in view: its holds hear whenever the token comes into view or leaves it. A token made out of view is not heard of
 * until it comes into view, so whoever makes a token's sprite calls the returned function once the token is filed.
 */
export function artFollowsView(boxes: TokenBoxes, sprite: (tokenId: string) => TokenGroupContainer | null): (tokenId: string) => void {
  const tell = (tokenId: string, shown: boolean): void => {
    const group = sprite(tokenId);
    if (!group) return;
    group.artHold.setSeen(shown);
    setTokenLookSeen(group, shown);
  };
  boxes.watch(tell);
  return (tokenId) => tell(tokenId, boxes.shows(tokenId));
}
