import { Color, GlProgram, Mesh, MeshGeometry, Rectangle, Shader, Texture, UniformGroup, type Container, type Renderer, type TextureSource } from 'pixi.js';
import type { LookBox, LookClip } from '../../../../tokenLooks/lookLayout';
import { HIGHP } from '../../../lighting/engine/gpu';
import type { Placed } from '../composedPictures';
import { wholeSource } from '../cutMesh';
import type { DrawnPart } from '../lookParts';
import { bodyOf } from './bodyTexture';
import { depthFragment, DEPTH_VERTEX, type DepthProgram } from './depthShader';
import { eyeOver } from './eye';
import { LAMP_REACH } from './lamps';
import { LampUniforms } from './lampUniforms';
import { paintedShade, type PaintedAt } from './paintedShade';
import { FULL_WIDTH, RELIEF, ROUND } from './relief';
import type { RingRelief } from './ringRelief';
import { SHADE_PAD, SHADE_WIDTHS, shadeOf } from './shadeMaps';

/** The parts of a token that lie at depths of their own, as `layOutLook` places them. */
export interface DepthParts {
  /** The token's radius: what depths and shadows are measured in. */
  readonly radius: number;
  readonly art: Placed;
  /** Whether the art shows new frames. */
  readonly moves: boolean;
  /** `painted`: where it and the art lay when the art's shadow may have been painted on it (`paintedShade`); null for no picture. */
  readonly back: (Placed & { readonly tint: number; readonly painted: PaintedAt | null }) | null;
  /** The ring, whether it shows new frames, its form (null where its picture cannot be read), the circle its inner edge follows around (`x`, `y`), the radius the art meets it at (`uMeets`), and whether nothing of it lies inside that. */
  readonly ring: (Placed & { readonly tint: number; readonly moves: boolean; readonly relief: RingRelief | null; readonly rim: { readonly x: number; readonly y: number; readonly radius: number; readonly meets: number }; readonly clear: boolean }) | null;
  /** What cuts the art and the background; `shape` is the picture of a clip that is a box. */
  readonly clip: LookClip;
  readonly shape: Texture | null;
  /** Where the art comes over the ring, null for nowhere: a slice, and where that is not all of it a picture over the art's box, opaque where it does. */
  readonly over: { readonly at: number; readonly width: number; readonly picture: Texture | null; readonly painted: boolean } | null;
}

export const DEPTH_PART_LABEL = 'tokenDepth';
/** How much of a clear opening its ring's wall never reaches into, however the token is seen. */
const CLEAR_SHARE = 0.84;
/** Texels a radius the shader's blur levels are counted from (`uLod`). */
const BLUR_TEXELS = 128;

const programs: Partial<Record<DepthProgram, GlProgram>> = {};
const NO_EYE = new UniformGroup({ uEye: { value: new Float32Array(3), type: 'vec3<f32>' } });

// With both outlines available, the compiler can leave the live picture's five reads out of every shadow sample.
function depthProgram(kind: DepthProgram): GlProgram {
  return programs[kind] ??= GlProgram.from({ vertex: DEPTH_VERTEX, fragment: depthFragment(kind), name: `atlas-token-depth-${kind}`, preferredFragmentPrecision: HIGHP });
}

function isShown(view: Container): boolean {
  for (let at: Container | null = view; at; at = at.parent) {
    if (!at.visible || !at.renderable || at.alpha <= 0) return false;
  }
  return true;
}

const blurLevel = (texture: Texture, box: LookBox, radius: number): number => Math.log2((texture.width * radius) / (box.width * BLUR_TEXELS));

const rgb = (tint: number): number[] => [...new Color(tint).toRgbArray()];

function vector(...values: number[]): { value: Float32Array; type: 'vec2<f32>' | 'vec3<f32>' | 'vec4<f32>' } {
  return { value: new Float32Array(values), type: `vec${values.length as 2 | 3 | 4}<f32>` };
}

/** How deep a ring's edges are rounded: seen from aside they draw back by a share of it, and never past where the art under them ends, `under` radii further out. */
const roundingOf = (under: number): number => Math.min(ROUND, Math.max(0, under) / RELIEF.most);

/** Around what a clip lets through: it stays as it is where a scene's rings are smaller. */
const clipBoxOf = (clip: NonNullable<LookClip>): LookBox => ('radius' in clip ? { x: -clip.radius, y: -clip.radius, width: clip.radius * 2, height: clip.radius * 2 } : clip.box);

/** Tight box around the token's drawn parts, before parallax and shadow expansion in the vertex shader. */
function reachOf({ radius, art, back, ring, over, clip }: DepthParts): LookBox {
  const boxes = [
    ...(ring ? [{ x: -radius, y: -radius, width: radius * 2, height: radius * 2 }, ring.box] : []),
    ...(ring && clip ? [clipBoxOf(clip)] : []),
    ...(over || !ring ? [art.box] : []),
    ...(!ring && back ? [back.box] : []),
  ];
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}

/** Octagon enclosing all parts inside `box`, chamfering any corner that neither the circular ring nor rectangular parts reach. */
function hullOf(parts: DepthParts, box: LookBox): { positions: Float32Array; uvs: Float32Array; indices: Uint32Array } {
  const { ring, art, back, over, clip } = parts;
  const [x0, y0, x1, y1] = [box.x, box.y, box.x + box.width, box.y + box.height];
  const rects = [...(ring && !ring.clear ? [ring.box] : []), ...(ring && clip && 'box' in clip ? [clip.box] : []), ...(over || !ring ? [art.box] : []), ...(!ring && back ? [back.box] : [])];
  const circles = [
    ...(ring?.clear ? [{ x: ring.box.x + ring.box.width / 2, y: ring.box.y + ring.box.height / 2, r: Math.max(ring.box.width, ring.box.height) / 2 }] : []),
    ...(ring && clip && 'radius' in clip ? [{ x: 0, y: 0, r: clip.radius }] : []),
  ];
  // Longer cuts of two corners would cross, and the pixels between them be drawn twice.
  const longest = Math.min(box.width, box.height) / 2;
  const corners: readonly [number, number, number, number][] = [[x0, y0, 0, 0], [x1, y0, 1, 0], [x1, y1, 1, 1], [x0, y1, 0, 1]];
  const pos: number[] = [];
  const uv: number[] = [];
  for (const [cx, cy, u, v] of corners) {
    const [sx, sy] = [u * 2 - 1, v * 2 - 1];
    let support = -Infinity;
    for (const c of circles) support = Math.max(support, sx * c.x + sy * c.y + Math.SQRT2 * c.r);
    for (const r of rects) support = Math.max(support, Math.max(sx * r.x, sx * (r.x + r.width)) + Math.max(sy * r.y, sy * (r.y + r.height)));
    const cut = Math.min(longest, Math.max(0, sx * cx + sy * cy - support));
    if (cut > 1e-3) {
      // Ordered clockwise around the perimeter.
      const first = sx * sy > 0 ? [cx, cy - sy * cut] : [cx - sx * cut, cy];
      const second = sx * sy > 0 ? [cx - sx * cut, cy] : [cx, cy - sy * cut];
      pos.push(first[0]!, first[1]!, second[0]!, second[1]!);
      uv.push(u, v, u, v);
    } else {
      pos.push(cx, cy);
      uv.push(u, v);
    }
  }
  const n = pos.length / 2;
  const indices = new Uint32Array((n - 2) * 3);
  for (let i = 0; i < n - 2; i++) indices.set([0, i + 1, i + 2], i * 3);
  return { positions: new Float32Array(pos), uvs: new Float32Array(uv), indices };
}

/** Whether every picture of `parts` shows the whole of its source: the shader samples the sources themselves. */
export const showsDepth = ({ art, back, ring, shape, over }: DepthParts): boolean =>
  [art.texture, back?.texture, ring?.texture, shape, over?.picture].every((texture) => !texture || wholeSource(texture));

/**
 * The token drawn with depth, one mesh in place of its background, art, ring and the art over the ring. Its shader reads
 * where the token lies under the view, so a pan or a zoom costs it nothing but its pixels.
 */
export function depthPart(parts: DepthParts): DrawnPart {
  const { radius, art, back, ring, clip, shape, over, moves } = parts;
  const scaled = ({ x, y, width, height }: LookBox): ReturnType<typeof vector> => vector(x / radius, y / radius, width / radius, height / radius);
  const shadeMap = ({ x, y, width, height }: LookBox): ReturnType<typeof vector> => {
    const side = Math.max(width, height) / radius;
    const invSpan = 1 / (side * (1 + 2 * SHADE_PAD));
    return vector(0.5 - ((x + width / 2) / radius) * invSpan, 0.5 - ((y + height / 2) / radius) * invSpan, invSpan, 1 / (side * SHADE_WIDTHS.least));
  };
  const disc = clip && 'radius' in clip ? clip.radius : clip ? 0 : radius;
  const rim = ring?.rim ?? { x: 0, y: 0, radius, meets: radius };
  const source = (texture: Texture | null | undefined): TextureSource => (texture ?? Texture.WHITE).source;
  const none = { x: -radius, y: -radius, width: radius * 2, height: radius * 2 };
  const light = new LampUniforms(radius);
  const painted = back?.painted && !moves ? paintedShade(back.texture.source, art.texture.source, back.painted) : null;
  const [artShade, ringShade] = [moves ? null : shadeOf(art.texture.source, art.box), ring && !ring.moves ? shadeOf(ring.texture.source, ring.box) : null];
  const reach = reachOf(parts);
  const { x, y, width, height } = reach;
  const resources: Record<string, UniformGroup | TextureSource> = {
    light: light.group,
    depth: new UniformGroup({
      uRadius: { value: radius, type: 'f32' },
      uBounds: vector(x / radius, y / radius, (x + width) / radius, (y + height) / radius),
      uArtBox: scaled(art.box),
      uBackBox: scaled(back?.box ?? none),
      uRingBox: scaled(ring?.box ?? none),
      uArtMap: shadeMap(art.box),
      uRingMap: shadeMap(ring?.box ?? none),
      uOpening: vector(0, 0, disc / radius),
      uShapeBox: scaled(clip && 'box' in clip ? clip.box : none),
      uClear: { value: ring?.clear ? (rim.radius / radius) * CLEAR_SHARE : 0, type: 'f32' },
      uMeets: { value: rim.meets / radius, type: 'f32' },
      uRim: vector(rim.x / radius, rim.y / radius, rim.radius / radius),
      uArc: vector(over?.at ?? 0, over?.width ?? 0, over?.picture ? (over.painted ? 2 : 1) : 0),
      uHas: vector(ring ? 1 : 0, back ? 1 : 0, painted?.paper ?? 0),
      uLod: vector(blurLevel(art.texture, art.box, radius), ring ? blurLevel(ring.texture, ring.box, radius) : 0, moves ? 0.03 : 1),
      uMapped: vector(artShade ? 1 : 0, ringShade ? 1 : 0),
      uThick: { value: Math.min(1, art.box.width / radius / FULL_WIDTH, art.box.height / radius / FULL_WIDTH), type: 'f32' },
      uRelieved: vector(ring?.relief ? 1 : 0, ring?.relief?.gloss ?? 0, ring && ringShade ? roundingOf((disc - rim.radius) / radius) : 0),
      uPaintedBy: vector(ring?.relief?.painted?.x ?? 0, ring?.relief?.painted?.y ?? 0, ring?.relief?.painted ? 1 : 0),
      uRingTint: vector(...rgb(ring?.tint ?? 0xffffff)),
      uBackTint: vector(...rgb(back?.tint ?? 0xffffff)),
    }),
    // Of no view yet: the first picture it is drawn in gives it that view's eye.
    eye: NO_EYE,
    uArt: source(art.texture),
    uBody: bodyOf(art.texture.source, moves),
    uBack: source(back?.texture),
    uRing: source(ring?.texture),
    uPainted: painted?.left ?? source(null),
    uArtShade: artShade ?? source(null),
    uRingShade: ringShade ?? source(null),
    uRelief: source(ring?.relief?.texture),
    uShape: source(shape),
    uSlice: source(over?.picture),
  };
  const geometry = new MeshGeometry(hullOf(parts, reach));
  const mapped = !!artShade && !!ringShade;
  const shader = new Shader({ glProgram: depthProgram(mapped ? 'mapped' : 'general'), resources });
  // The art as its texture, so the blend follows how its source stores alpha.
  const mesh = new Mesh({ geometry, shader, texture: art.texture, label: DEPTH_PART_LABEL, eventMode: 'none' });
  // A filter over the token (its grey when downed) takes in as much as its shadows may ever reach.
  const far = radius * (LAMP_REACH + 0.45);
  mesh.boundsArea = new Rectangle(x - far, y - far, width + 2 * far, height + 2 * far);
  mesh.onRender = (renderer: Renderer) => {
    const root = mesh.parentRenderGroup?.root;
    if (!root || !isShown(mesh)) return;
    const eye = eyeOver(root);
    eye.look(renderer);
    if (shader.resources.eye !== eye.group) shader.resources.eye = eye.group;
    light.follow(mesh);
    if (mapped) shader.glProgram = depthProgram(light.combined ? 'combined' : 'mapped');
  };
  return { view: mesh, x: 0, y: 0 };
}
