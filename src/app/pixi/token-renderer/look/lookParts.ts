import { Container, Graphics, Mesh, Sprite, type MeshGeometry, type Shader, type Texture } from 'pixi.js';
import type { LookBox } from '../../../tokenLooks/lookLayout';
import { arcShades, type ArcCut } from '../../../tokenLooks/overArc';
import { piecesGeometry } from './clipGeometry';
import { destroyTree } from '../../utils/destroyTree';

/** One display object of a token's look and where its centre lies on the unturned token, so a turn carries it round. */
export interface DrawnPart {
  readonly view: Container;
  readonly x: number;
  readonly y: number;
}

/** The token's ring, as drawn, under the name the rest of the token renderer has always found it by. */
export const RING_PART_LABEL = 'tokenRing';
export const ART_PART_LABEL = 'tokenArt';
/** The labels the look's two layers go by: what lies under the glass, and what over it. Both grey with a downed token. */
export const LOOK_BEHIND_LABEL = 'tokenLookBehind';
export const LOOK_FRONT_LABEL = 'tokenLookFront';

/** Turns `part` with the token about its centre: a part beside the centre goes round it. */
export function turnPart(part: DrawnPart, rotation: number): void {
  const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
  part.view.rotation = rotation;
  if (part.x !== 0 || part.y !== 0) part.view.position.set(part.x * cos - part.y * sin, part.x * sin + part.y * cos);
}

/**
 * Destroys `part` with the geometry and shader it was made with, which no other part shares: a mesh keeps neither alive,
 * and a shader left over keeps listening to the pictures it was bound to. The shader's program stays for the next.
 */
export function destroyPart(part: DrawnPart): void {
  const own = [part.view, ...part.view.children].flatMap((view) => {
    const mesh: Mesh<MeshGeometry, Shader> | null = view instanceof Mesh ? view : null;
    return mesh ? [{ geometry: mesh.geometry, shader: mesh.shader }] : [];
  });
  destroyTree(part.view);
  for (const { geometry, shader } of own) {
    shader?.destroy();
    geometry.destroy(true);
  }
}

const centreOf = (box: LookBox): { x: number; y: number } => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** `texture` stretched over `box`, its centre where the box's is. */
export function spritePart(texture: Texture, box: LookBox, label: string, tint?: number): DrawnPart {
  const sprite = new Sprite({ texture, anchor: 0.5, label, eventMode: 'none' });
  sprite.width = box.width;
  sprite.height = box.height;
  if (tint !== undefined) sprite.tint = tint;
  return { view: sprite, ...centreOf(box) };
}

/** `texture` drawn where `geometry` lies, which is laid out around the token's centre already. */
export function meshPart(texture: Texture, geometry: MeshGeometry, label: string, tint?: number): DrawnPart {
  const mesh = new Mesh({ geometry, texture, label, eventMode: 'none' });
  if (tint !== undefined) mesh.tint = tint;
  return { view: mesh, x: 0, y: 0 };
}

/** What the slice `cut` holds of a picture laid over `box`, a mesh for each of its shades, so it stays in the batch; null where that is nothing. */
export function slicePart(texture: Texture, cut: ArcCut, box: LookBox, label: string): DrawnPart | null {
  const shades = arcShades(cut, box);
  if (shades.length === 0) return null;
  const view = new Container({ label, eventMode: 'none', interactiveChildren: false });
  for (const { alpha, pieces } of shades) {
    const mesh = view.addChild(new Mesh({ geometry: piecesGeometry(pieces, box), texture, eventMode: 'none' }));
    mesh.alpha = alpha;
  }
  return { view, x: 0, y: 0 };
}

/**
 * A plain ring in the ring's place while no picture of any ring has loaded: a band from the art's edge to the ring's,
 * as wide as the inset it stands in.
 */
export function standInRing(art: number, ring: LookBox, tint: number): DrawnPart {
  const graphics = new Graphics({ label: RING_PART_LABEL, eventMode: 'none' });
  const strokeWidth = Math.max(2, (ring.width - art) / 2);
  graphics.circle(0, 0, Math.max(0, ring.width / 2 - strokeWidth / 2));
  graphics.stroke({ width: strokeWidth, color: 0xffffff, alpha: 0.95, alignment: 0.5 });
  graphics.tint = tint;
  return { view: graphics, ...centreOf(ring) };
}

/** Paints a gradient from the first colour at the top to the second at the bottom over a whole canvas. */
export function gradientPainter([from, to]: readonly [string, string]): (context: CanvasRenderingContext2D, width: number, height: number) => void {
  return (context, width, height) => {
    const gradient = context.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, from);
    gradient.addColorStop(1, to);
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  };
}

/** `box` grown by `scale` about the token's centre. */
export function scaledBox(box: LookBox, scale: number): LookBox {
  return scale === 1 ? box : { x: box.x * scale, y: box.y * scale, width: box.width * scale, height: box.height * scale };
}
