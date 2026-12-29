import { Color, Container, GlProgram, Mesh, MeshGeometry, Rectangle, Shader, Texture, UniformGroup, type Renderer, type TextureSource } from 'pixi.js';
import type { LookBox, LookClip } from '../../../../tokenLooks/lookLayout';
import { HIGHP } from '../../../lighting/engine/gpu';
import type { Placed } from '../composedPictures';
import { wholeSource } from '../cutMesh';
import type { DrawnPart } from '../lookParts';
import { artMaskOf, bodyOf } from './bodyTexture';
import { depthFragment, depthVertex } from './depthShader';
import { eyeOver } from './eye';
import { annulusOf, tightHullOf } from './hull';
import { LAMP_REACH } from './lamps';
import { LampUniforms } from './lampUniforms';
import { MAP_SHADOW_FRAGMENT, MAP_SHADOW_VERTEX } from './mapShadowShader';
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

let singleProgram: GlProgram | null = null;
let bodyProgram: GlProgram | null = null;
let shadowProgram: GlProgram | null = null;
const NO_EYE = new UniformGroup({ uEye: { value: new Float32Array(3), type: 'vec3<f32>' } });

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
  const hull = tightHullOf({ radius, artBox: art.box, artMask: artMaskOf(art.texture.source, moves), backBox: back?.box ?? null, ring, clip, over });
  const { x, y, width, height } = hull.box;
  const depthUniforms = new UniformGroup({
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
  });
  const bodySource = bodyOf(art.texture.source, moves);
  const artShadeSource = artShade ?? source(null);
  const ringShadeSource = ringShade ?? source(null);
  const shapeSource = source(shape);
  const sliceSource = source(over?.picture);
  const bodyResources: Record<string, UniformGroup | TextureSource> = {
    light: light.group,
    depth: depthUniforms,
    // Of no view yet: the first picture it is drawn in gives it that view's eye.
    eye: NO_EYE,
    uArt: source(art.texture),
    uBody: bodySource,
    uBack: source(back?.texture),
    uRing: source(ring?.texture),
    uPainted: painted?.left ?? source(null),
    uArtShade: artShadeSource,
    uRingShade: ringShadeSource,
    uRelief: source(ring?.relief?.texture),
    uShape: shapeSource,
    uSlice: sliceSource,
  };
  const far = radius * (LAMP_REACH + 0.45);
  const boundsArea = new Rectangle(x - far, y - far, width + 2 * far, height + 2 * far);
  const canSplit = artShade !== null && (!ring || ringShade !== null);
  if (!canSplit) {
    singleProgram ??= GlProgram.from({ vertex: depthVertex(true), fragment: depthFragment(true), name: 'atlas-token-depth', preferredFragmentPrecision: HIGHP });
    const shader = new Shader({ glProgram: singleProgram, resources: bodyResources });
    const mesh = new Mesh({ geometry: new MeshGeometry(hull), shader, texture: art.texture, label: DEPTH_PART_LABEL, eventMode: 'none' });
    mesh.boundsArea = boundsArea;
    mesh.onRender = (renderer: Renderer) => {
      const root = mesh.parentRenderGroup?.root;
      if (!root || !isShown(mesh)) return;
      const eye = eyeOver(root);
      eye.look(renderer);
      if (shader.resources.eye !== eye.group) shader.resources.eye = eye.group;
      light.follow(mesh);
    };
    return { view: mesh, x: 0, y: 0 };
  }
  shadowProgram ??= GlProgram.from({ vertex: MAP_SHADOW_VERTEX, fragment: MAP_SHADOW_FRAGMENT, name: 'atlas-token-shadow', preferredFragmentPrecision: HIGHP });
  bodyProgram ??= GlProgram.from({ vertex: depthVertex(false), fragment: depthFragment(false), name: 'atlas-token-body', preferredFragmentPrecision: HIGHP });
  const opaqueBack = back !== null && (back.painted !== null || back.texture === Texture.WHITE);
  const innerRadius = ring && opaqueBack && disc > 0 ? Math.min(disc, rim.radius) * 0.9 : 0;
  const shadowShader = new Shader({
    glProgram: shadowProgram,
    resources: { light: light.group, depth: depthUniforms, eye: NO_EYE, uBody: bodySource, uArtShade: artShadeSource, uRingShade: ringShadeSource, uShape: shapeSource, uSlice: sliceSource },
  });
  const bodyShader = new Shader({ glProgram: bodyProgram, resources: bodyResources });
  const shadowMesh = new Mesh({ geometry: new MeshGeometry(annulusOf(hull, innerRadius)), shader: shadowShader, texture: Texture.WHITE, eventMode: 'none' });
  const bodyMesh = new Mesh({ geometry: new MeshGeometry(hull), shader: bodyShader, texture: art.texture, eventMode: 'none' });
  const view = new Container({ label: DEPTH_PART_LABEL, eventMode: 'none', interactiveChildren: false });
  view.addChild(shadowMesh, bodyMesh);
  view.boundsArea = boundsArea;
  view.onRender = (renderer: Renderer) => {
    const root = view.parentRenderGroup?.root;
    if (!root || !isShown(view)) return;
    const eye = eyeOver(root);
    eye.look(renderer);
    if (shadowShader.resources.eye !== eye.group) shadowShader.resources.eye = eye.group;
    if (bodyShader.resources.eye !== eye.group) bodyShader.resources.eye = eye.group;
    light.follow(view);
  };
  return { view, x: 0, y: 0 };
}
