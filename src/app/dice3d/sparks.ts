import * as THREE from 'three';

import { SPARK_FRAGMENT, SPARK_VERTEX } from './sparkShader';
import type { Vec3 } from './vectorMath';

export type SparkBurst = ({ kind: 'wall' } | { kind: 'landing'; spread: number }) & {
  count: number;
  at: Vec3;
  /** Wall normal or direction of the last roll. */
  dir: Vec3;
  drift: number;
  speed: number;
  drag: number;
  shell: number;
  /** Lifetime in seconds, scattered upwards. */
  life: number;
  size: number;
  /** Two colours, the hot core and the cold ash, mixed per spark. */
  hot: THREE.ColorRepresentation;
  cool: THREE.ColorRepresentation;
  gravity: number;
};

const CAPACITY = 420;

const HOT = new THREE.Color();
const COOL = new THREE.Color();
const MIX = new THREE.Color();

export class Sparks {
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly scale = { value: 900 };
  private readonly position: Float32Array;
  private readonly size: Float32Array;
  private readonly tint: Float32Array;
  private readonly fade: Float32Array;
  private readonly flash = new Float32Array(CAPACITY);
  private readonly velocity = new Float32Array(CAPACITY * 3);
  private readonly age = new Float32Array(CAPACITY);
  private readonly life = new Float32Array(CAPACITY);
  private readonly size0 = new Float32Array(CAPACITY);
  private readonly tint0 = new Float32Array(CAPACITY * 3);
  private readonly drag = new Float32Array(CAPACITY);
  private readonly gravity = new Float32Array(CAPACITY);
  /** Where the next spark is written: the ring buffer. */
  private next = 0;
  private alive = 0;

  constructor(
    scene: THREE.Scene,
    private readonly floorY: number,
  ) {
    const geometry = new THREE.BufferGeometry();
    this.position = new Float32Array(CAPACITY * 3);
    this.size = new Float32Array(CAPACITY);
    this.tint = new Float32Array(CAPACITY * 3);
    this.fade = new Float32Array(CAPACITY);
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3));
    geometry.setAttribute('aVelocity', new THREE.BufferAttribute(this.velocity, 3));
    geometry.setAttribute('aFlash', new THREE.BufferAttribute(this.flash, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geometry.setAttribute('aTint', new THREE.BufferAttribute(this.tint, 3));
    geometry.setAttribute('aFade', new THREE.BufferAttribute(this.fade, 1));
    // The bounds only keep `three` from culling sparks one by one: they fly
    // far, but the cloud as a whole is always in view.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);

    this.points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { uScale: this.scale },
        vertexShader: SPARK_VERTEX,
        fragmentShader: SPARK_FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
  }

  /** Viewport height and field of view change the conversion; both come from outside. */
  setViewport(heightPx: number, fovDegrees: number): void {
    this.scale.value = heightPx / (2 * Math.tan((fovDegrees * Math.PI) / 360));
  }

  emit(burst: SparkBurst): void {
    HOT.set(burst.hot);
    COOL.set(burst.cool);
    const heading = Math.atan2(burst.dir[2], burst.dir[0]);
    for (let n = 0; n < burst.count; n++) {
      const i = this.next;
      this.next = (this.next + 1) % CAPACITY;
      if (this.age[i]! >= this.life[i]!) this.alive++;

      this.flash[i] = 0;
      this.age[i] = 0;
      this.position[i * 3 + 1] = burst.at[1];
      if (n === 0) this.glint(i, burst);
      else if (burst.kind === 'wall') this.railSpark(i, burst, heading, n);
      else this.ember(i, burst, heading, burst.spread * burst.drift, n);
      this.drag[i] = burst.drag * (0.82 + Math.random() * 0.36);
      this.gravity[i] = burst.gravity;

      MIX.copy(COOL)
        .lerp(HOT, Math.random() ** 0.6)
        .toArray(this.tint0, i * 3);
    }
    this.points.geometry.getAttribute('aFlash').needsUpdate = true;
  }

  private glint(i: number, burst: SparkBurst): void {
    const wall = burst.kind === 'wall';
    const [nx, , nz] = burst.dir;
    const distance = wall ? 0 : burst.shell;
    this.position[i * 3] = burst.at[0] + nx * distance;
    this.position[i * 3 + 2] = burst.at[2] + nz * distance;
    // The shader uses the projected tangent to light the edge.
    this.velocity[i * 3] = nz;
    this.velocity[i * 3 + 1] = 0;
    this.velocity[i * 3 + 2] = -nx;
    this.flash[i] = wall ? 1 : 2;
    this.life[i] = wall ? 0.132 : 0.195;
    this.size0[i] = burst.size * (wall ? 16 : 15);
  }

  private railSpark(i: number, burst: SparkBurst, heading: number, n: number): void {
    // The first cuts skim the rim in both directions. The lighter filings
    // peel away behind them and hang in the air as the die leaves.
    const cut = n % 5 === 1;
    const dust = n % 3 === 0 && !cut;
    const side = n === 1 ? 1 : n === 6 ? -1 : Math.random() < 0.5 + burst.drift * 0.35 ? 1 : -1;
    const spread = cut ? side * (1.14 + Math.random() * 0.37) : (Math.random() - 0.5) * 2.64 + burst.drift * 0.66;
    const angle = heading - Math.max(-1.51, Math.min(1.51, spread));
    const speed = burst.speed * ((cut ? 1.59 : dust ? 0.18 : 0.5) + Math.random() ** 2 * (dust ? 0.4 : 0.75));
    const born = burst.shell * (0.6 + Math.random());
    this.position[i * 3] = burst.at[0] + Math.cos(angle) * born;
    this.position[i * 3 + 2] = burst.at[2] + Math.sin(angle) * born;
    this.velocity[i * 3] = Math.cos(angle) * speed;
    this.velocity[i * 3 + 1] = speed * (Math.random() - 0.31) * (cut ? 0.25 : 0.86);
    this.velocity[i * 3 + 2] = Math.sin(angle) * speed;
    this.age[i] = cut ? 0 : -(Math.random() ** 2) * (dust ? 0.065 : 0.021);
    this.life[i] = burst.life * ((cut ? 0.51 : dust ? 0.78 : 0.54) + Math.random() * 0.39);
    this.size0[i] = burst.size * ((dust ? 0.41 : cut ? 1.04 : 0.82) + Math.random() * 0.52);
  }

  private ember(i: number, burst: SparkBurst, heading: number, spread: number, n: number): void {
    const dust = n % 3 === 2;
    const streak = n % 6 === 1;
    // Follow the contacting edge out around the silhouette. Distant
    // embers catch later as the light reaches them.
    const side = Math.random() * 2 - 1;
    const arc = spread * side * Math.abs(side);
    const edge = heading + arc + (Math.random() - 0.5) * 0.43;
    const angle = edge - (Math.random() - 0.5) * 1.92 - burst.drift * 0.42;
    const speed = burst.speed * ((streak ? 1.17 : dust ? 0.2 : 0.48) + Math.random() ** 2 * 0.67);
    this.position[i * 3] = burst.at[0] + Math.cos(edge) * burst.shell;
    this.position[i * 3 + 2] = burst.at[2] + Math.sin(edge) * burst.shell;
    this.velocity[i * 3] = Math.cos(angle) * speed;
    this.velocity[i * 3 + 1] = speed * Math.random() * 0.74;
    this.velocity[i * 3 + 2] = Math.sin(angle) * speed;
    this.age[i] = -(Math.abs(arc) * 0.032 + Math.random() ** 2 * (dust ? 0.116 : 0.037));
    this.life[i] = burst.life * ((dust ? 0.71 : 0.35) + Math.random() * 0.39);
    this.size0[i] = burst.size * ((dust ? 0.48 : 0.6) + Math.random() * 0.56);
  }

  /** Whether any spark still glows. */
  get burning(): boolean {
    return this.alive > 0;
  }

  step(dt: number): void {
    if (this.alive === 0) {
      this.points.visible = false;
      return;
    }
    this.points.visible = true;
    let alive = 0;
    for (let i = 0; i < CAPACITY; i++) {
      const life = this.life[i]!;
      if (this.age[i]! >= life) {
        this.fade[i] = 0;
        continue;
      }
      // Show a fresh impact before advancing it by a potentially long frame.
      const age = this.age[i]!;
      const elapsed = age <= 0 ? Math.min(dt + age, 1 / 120) : dt;
      this.age[i] = Math.max(0, age) + elapsed;
      const u = this.age[i]! / life;
      if (u >= 1) {
        this.fade[i] = 0;
        continue;
      }
      alive++;

      if (u < 0) {
        this.fade[i] = 0;
        continue;
      }

      const x = i * 3;
      const y = x + 1;
      const z = x + 2;
      const flash = this.flash[i]! > 0;
      if (!flash) {
        const drag = this.drag[i]!;
        const slow = Math.exp(-drag * elapsed);
        const travel = (1 - slow) / drag;
        const terminal = this.gravity[i]! / drag;
        this.position[x] = this.position[x]! + this.velocity[x]! * travel;
        this.position[y] = this.position[y]! + (this.velocity[y]! + terminal) * travel - terminal * elapsed;
        this.position[z] = this.position[z]! + this.velocity[z]! * travel;
        this.velocity[x] = this.velocity[x]! * slow;
        this.velocity[y] = (this.velocity[y]! + terminal) * slow - terminal;
        this.velocity[z] = this.velocity[z]! * slow;
        if (this.position[y] < this.floorY) {
          this.position[y] = this.floorY;
          this.velocity[y] = Math.abs(this.velocity[y]) * 0.26;
        }
      }

      const heat = 1 - u;
      this.size[i] = this.size0[i]! * (0.65 + 0.35 * heat);
      this.fade[i] = flash ? heat * heat : Math.sqrt(heat) * (0.84 + 0.16 * Math.sin(u * 16 + i));
      this.tint[x] = this.tint0[x]!;
      this.tint[y] = this.tint0[y]! * (0.52 + heat * 0.48);
      this.tint[z] = this.tint0[z]!;
    }
    this.alive = alive;
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('aVelocity').needsUpdate = true;
    g.getAttribute('aSize').needsUpdate = true;
    g.getAttribute('aTint').needsUpdate = true;
    g.getAttribute('aFade').needsUpdate = true;
  }

  /**
   * All glow off at once. For a stage handed on to the next throw: its first
   * frame must not inherit the previous throw's sparks. An age beyond any
   * lifetime means "dead" everywhere.
   */
  clear(): void {
    this.age.fill(Number.POSITIVE_INFINITY);
    this.fade.fill(0);
    this.alive = 0;
    this.points.visible = false;
  }
}
