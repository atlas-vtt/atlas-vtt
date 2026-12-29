// Slim Three.js declarations for the 10 files in src/app/dice3d/ (avoids loading 418 @types/three
// and @types/webxr files into the plugin program). tsconfig.shared.json overrides paths and checks
// src/app/dice3d/ against the full @types/three package on every check and verify run.

export type ColorRepresentation = Color | string | number;
export type ToneMapping = number;
export type ShadowMapType = number;
export type ColorSpace = string;

export declare const ACESFilmicToneMapping: ToneMapping;
export declare const VSMShadowMap: ShadowMapType;
export declare const SRGBColorSpace: ColorSpace;

export declare class Color {
  r: number; g: number; b: number;
  constructor(color?: ColorRepresentation);
  constructor(r: number, g: number, b: number);
  set(value: ColorRepresentation): this;
  setHex(hex: number): this;
  setRGB(r: number, g: number, b: number): this;
  copy(color: Color): this;
  clone(): Color;
  lerp(color: Color, alpha: number): this;
  getHex(): number;
  toArray(array?: number[] | ArrayLike<number>, offset?: number): number[] | ArrayLike<number>;
}

export declare class Vector2 {
  x: number; y: number;
  constructor(x?: number, y?: number);
  set(x: number, y: number): this;
}

export declare class Vector3 {
  x: number; y: number; z: number;
  constructor(x?: number, y?: number, z?: number);
  set(x: number, y: number, z: number): this;
  copy(v: Vector3): this;
  clone(): Vector3;
  add(v: Vector3): this;
  sub(v: Vector3): this;
  multiplyScalar(s: number): this;
  setScalar(s: number): this;
  lerp(v: Vector3, alpha: number): this;
  normalize(): this;
  length(): number;
  applyQuaternion(q: Quaternion): this;
  project(camera: Camera): this;
  unproject(camera: Camera): this;
}

export declare class Quaternion {
  x: number; y: number; z: number; w: number;
  constructor(x?: number, y?: number, z?: number, w?: number);
  set(x: number, y: number, z: number, w: number): this;
  copy(q: Quaternion): this;
  clone(): Quaternion;
  invert(): this;
  multiply(q: Quaternion): this;
  setFromAxisAngle(axis: Vector3, angle: number): this;
}

export declare class Sphere {
  center: Vector3; radius: number;
  constructor(center?: Vector3, radius?: number);
  set(center: Vector3, radius: number): this;
}

export declare class Object3D {
  position: Vector3;
  quaternion: Quaternion;
  scale: Vector3;
  rotation: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
  visible: boolean;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  frustumCulled: boolean;
  userData: Record<string, unknown>;
  children: Object3D[];
  parent: Object3D | null;
  add(...objects: Object3D[]): this;
  remove(...objects: Object3D[]): this;
  lookAt(x: number | Vector3, y?: number, z?: number): void;
  updateMatrixWorld(force?: boolean): void;
  traverse(cb: (object: Object3D) => void): void;
}

export declare class Texture {
  image: HTMLCanvasElement | HTMLImageElement | null;
  colorSpace: ColorSpace;
  anisotropy: number;
  needsUpdate: boolean;
  flipY: boolean;
  generateMipmaps: boolean;
  dispose(): void;
  clone(): Texture;
}

export declare class CanvasTexture extends Texture {
  constructor(canvas: HTMLCanvasElement);
}

export declare class BufferAttribute {
  array: ArrayLike<number>;
  itemSize: number;
  count: number;
  needsUpdate: boolean;
  constructor(array: ArrayLike<number>, itemSize: number, normalized?: boolean);
  setXYZ(index: number, x: number, y: number, z: number): this;
  setX(index: number, x: number): this;
  setY(index: number, y: number): this;
  setZ(index: number, z: number): this;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
}

export declare class Float32BufferAttribute extends BufferAttribute {
  constructor(array: ArrayLike<number> | number[], itemSize: number, normalized?: boolean);
}

export declare class BufferGeometry {
  attributes: Record<string, BufferAttribute>;
  boundingSphere: Sphere | null;
  constructor();
  setAttribute(name: string, attribute: BufferAttribute): this;
  getAttribute(name: string): BufferAttribute;
  setIndex(index: number[] | BufferAttribute | null): this;
  computeVertexNormals(): void;
  computeBoundingSphere(): void;
  setDrawRange(start: number, count: number): void;
  rotateX(angle: number): this;
  rotateY(angle: number): this;
  rotateZ(angle: number): this;
  dispose(): void;
}

export declare class PlaneGeometry extends BufferGeometry {
  constructor(width?: number, height?: number, widthSegments?: number, heightSegments?: number);
}

export declare class Material {
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
  depthTest: boolean;
  visible: boolean;
  needsUpdate: boolean;
  dispose(): void;
  clone(): this;
}

export interface MeshPhysicalMaterialParameters {
  color?: ColorRepresentation; map?: Texture | null; bumpMap?: Texture | null; bumpScale?: number;
  roughnessMap?: Texture | null; roughness?: number; metalness?: number; clearcoat?: number;
  clearcoatRoughness?: number; reflectivity?: number; envMapIntensity?: number;
  transparent?: boolean; opacity?: number; depthWrite?: boolean;
}

export declare class MeshPhysicalMaterial extends Material {
  color: Color; map: Texture | null; bumpMap: Texture | null; bumpScale: number;
  roughnessMap: Texture | null; roughness: number; metalness: number; clearcoat: number;
  clearcoatRoughness: number; envMapIntensity: number;
  constructor(params?: MeshPhysicalMaterialParameters);
}

export declare class ShadowMaterial extends Material {
  color: Color;
  constructor(params?: { color?: ColorRepresentation; opacity?: number; transparent?: boolean; depthWrite?: boolean });
}

export interface IUniform<T = unknown> { value: T; }

export declare class ShaderMaterial extends Material {
  uniforms: Record<string, IUniform>;
  vertexShader: string;
  fragmentShader: string;
  constructor(params?: {
    uniforms?: Record<string, IUniform>; vertexShader?: string; fragmentShader?: string;
    transparent?: boolean; depthWrite?: boolean; depthTest?: boolean; blending?: number;
  });
}

export declare class PointsMaterial extends Material {
  color: Color; size: number; sizeAttenuation: boolean; vertexColors: boolean;
  constructor(params?: {
    color?: ColorRepresentation; size?: number; sizeAttenuation?: boolean;
    transparent?: boolean; opacity?: number; depthWrite?: boolean; vertexColors?: boolean;
  });
}

export declare class Mesh<G extends BufferGeometry = BufferGeometry, M extends Material | Material[] = Material> extends Object3D {
  geometry: G; material: M;
  constructor(geometry?: G, material?: M);
}

export declare class Points<G extends BufferGeometry = BufferGeometry, M extends Material = Material> extends Object3D {
  geometry: G; material: M;
  constructor(geometry?: G, material?: M);
}

export declare class Scene extends Object3D {
  environmentIntensity: number;
  environment: Texture | null; background: Color | Texture | null;
  constructor();
}

export declare class Matrix4 {
  multiplyMatrices(a: Matrix4, b: Matrix4): this;
}

export declare class Plane {
  normal: Vector3;
  distanceToPoint(point: Vector3): number;
}

export declare class Frustum {
  planes: Plane[];
  setFromProjectionMatrix(m: Matrix4): this;
}

export declare class Camera extends Object3D {
  matrixWorldInverse: Matrix4;
  projectionMatrix: Matrix4;
  updateProjectionMatrix(): void;
}

export declare class PerspectiveCamera extends Camera {
  fov: number; aspect: number; near: number; far: number;
  constructor(fov?: number, aspect?: number, near?: number, far?: number);
  setViewOffset(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void;
  clearViewOffset(): void;
}

export declare class OrthographicCamera extends Camera {
  left: number; right: number; top: number; bottom: number; near: number; far: number;
  constructor(left?: number, right?: number, top?: number, bottom?: number, near?: number, far?: number);
}

export declare class DirectionalLightShadow {
  camera: OrthographicCamera; mapSize: Vector2; bias: number; normalBias: number;
  radius: number; blurSamples: number; map: WebGLRenderTarget | null;
  dispose(): void;
}

export declare class Light extends Object3D {
  color: Color; intensity: number;
  dispose(): void;
}

export declare class DirectionalLight extends Light {
  target: Object3D; shadow: DirectionalLightShadow;
  constructor(color?: ColorRepresentation, intensity?: number);
}

export declare class AmbientLight extends Light {
  constructor(color?: ColorRepresentation, intensity?: number);
}

export declare class WebGLRenderTarget {
  texture: Texture; width: number; height: number;
  dispose(): void;
}

export declare class WebGLShadowMap {
  enabled: boolean; type: ShadowMapType; autoUpdate: boolean; needsUpdate: boolean;
}

export declare class WebGLRenderer {
  domElement: HTMLCanvasElement;
  toneMapping: ToneMapping;
  toneMappingExposure: number;
  shadowMap: WebGLShadowMap;
  capabilities: { getMaxAnisotropy(): number; maxTextureSize: number };
  constructor(params?: { canvas?: HTMLCanvasElement; alpha?: boolean; antialias?: boolean; preserveDrawingBuffer?: boolean; powerPreference?: string });
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setViewport(x: number, y: number, width: number, height: number): void;
  setScissor(x: number, y: number, width: number, height: number): void;
  setScissorTest(enable: boolean): void;
  setClearColor(color: ColorRepresentation, alpha?: number): void;
  clear(color?: boolean, depth?: boolean, stencil?: boolean): void;
  render(scene: Object3D, camera: Camera): void;
  forceContextLoss(): void;
  dispose(): void;
  getContext(): WebGLRenderingContext | WebGL2RenderingContext;
}

export declare class PMREMGenerator {
  constructor(renderer: WebGLRenderer);
  fromScene(scene: Scene, sigma?: number, near?: number, far?: number, options?: { size?: number; position?: Vector3 }): WebGLRenderTarget;
  compileEquirectangularShader(): void;
  dispose(): void;
}
