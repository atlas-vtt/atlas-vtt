import { Container, Sprite } from 'pixi.js';
import type { TokenOverlay } from '../../api/apiTypes';
import { tokenOverlays } from '../../api/extensionPoints';
import { destroyTree } from '../utils/destroyTree';
import { holdPicture, type PictureHold } from './look/lookPictures';
import { footprintRingOf } from './tokenArtwork';
import { getTokenRingOuterDiameter } from './tokenRingMetrics';
import type { TokenGroupContainer } from './types';

export const OVERLAYS_LABEL = 'tokenOverlays';
/** Above the art, ring and glass, below the downed skull and the hidden-token marker. */
const OVERLAYS_Z_INDEX = 4;

/**
 * The pictures other plugins draw over every token (`AtlasApi.tokens.addOverlay`). One layer per token over its ring,
 * scaled by the ring and turned with the art as the ring is (`SpriteFactory.updateTokenRotation`); a child of the
 * token's group, so it moves, hides and goes with its token, in the player window too. Each layer holds the pictures
 * it shows (`holdPicture`), loaded once and shared with every token and ring that shows them, until it is destroyed.
 */
export class TokenOverlays {
  /** The overlays each layer was built from, once every picture of them had loaded. */
  private readonly built = new WeakMap<Container, readonly TokenOverlay[]>();
  /** The loads this renderer waits for, so it redraws once per picture, not once per token. */
  private readonly awaiting = new WeakSet<Promise<void>>();

  /** `redrawAll` must update every token and draw a frame: a picture arriving after its tokens is invisible to the render scheduler. */
  constructor(private readonly redrawAll: () => void) {}

  /** Gives `tokenGroup` a layer of the overlays added now, or takes its layer off when there are none. */
  public update(tokenGroup: TokenGroupContainer): void {
    const overlays = tokenOverlays.list();
    const existing = tokenGroup.getChildByLabel(OVERLAYS_LABEL);
    if (existing && this.built.get(existing) === overlays) return;
    // Built before the old layer goes, so a picture both show stays loaded.
    const layer = overlays.length > 0 ? this.layerOf(overlays) : null;
    if (existing) destroyTree(existing);
    if (!layer) return;
    tokenGroup.addChild(layer);
    tokenGroup.sortChildren();
    this.refresh(tokenGroup);
  }

  private layerOf(overlays: readonly TokenOverlay[]): Container {
    const layer = new Container({ label: OVERLAYS_LABEL, zIndex: OVERLAYS_Z_INDEX, eventMode: 'none' });
    const holds = overlays.map((overlay) => holdPicture(overlay.image));
    layer.once('destroyed', () => { for (const hold of holds) hold.release(); });
    let complete = true;
    overlays.forEach((overlay, index) => {
      const hold = holds[index]!;
      // A picture that failed stays out.
      if (hold.failed) return;
      if (!hold.texture) {
        complete = false;
        this.await(hold);
        return;
      }
      // Sized for a ring one unit across; the layer scales it to the ring.
      layer.addChild(new Sprite({ texture: hold.texture, anchor: 0.5, scale: overlay.span / hold.texture.width }));
    });
    if (complete) this.built.set(layer, overlays);
    return layer;
  }

  private await(hold: PictureHold): void {
    if (this.awaiting.has(hold.settled)) return;
    this.awaiting.add(hold.settled);
    void hold.settled.then(() => this.redrawAll());
  }

  /** Sizes and turns the layer again with the ring, after the ring was rebuilt. */
  public refresh(tokenGroup: TokenGroupContainer): void {
    const layer = tokenGroup.getChildByLabel(OVERLAYS_LABEL);
    if (!layer) return;
    layer.scale.set(ringDiameter(tokenGroup));
    layer.rotation = tokenGroup.getChildByLabel('tokenSprite')?.rotation ?? 0;
  }
}

/** The ring's outer diameter on the footprint, or where it would be on a token without one. */
function ringDiameter(tokenGroup: TokenGroupContainer): number {
  return footprintRingOf(tokenGroup) ?? getTokenRingOuterDiameter(tokenGroup.tokenSize, tokenGroup.strokeWidth);
}
