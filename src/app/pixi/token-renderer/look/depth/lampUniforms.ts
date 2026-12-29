import { Matrix, UniformGroup, type Container } from 'pixi.js';
import { DAYLIGHT, lightOn, type SceneLights, type TokenLight } from './lamps';
import { lightsOver } from './sceneLights';

const placed = new Matrix();

/** Where `view`'s middle lies in `root`, as it is now: PIXI works its own matrices out only after `onRender`. */
function placeIn(root: Container, view: Container): Matrix {
  placed.identity();
  for (let at: Container | null = view; at && at !== root; at = at.parent) {
    at.updateLocalTransform();
    placed.prepend(at.localTransform);
  }
  return placed;
}

/** The light on one token as its shader reads it, worked out again only when the token or the scene's lights changed. */
export class LampUniforms {
  readonly group = new UniformGroup({
    uFall: { value: new Float32Array(2), type: 'vec2<f32>' },
    uLamps: { value: new Float32Array(4), type: 'vec4<f32>' },
    uShares: { value: new Float32Array(3), type: 'vec3<f32>' },
    uHueA: { value: new Float32Array(3), type: 'vec3<f32>' },
    uHueB: { value: new Float32Array(3), type: 'vec3<f32>' },
  });
  private lights: SceneLights | null = null;
  private x = NaN;
  private y = NaN;

  constructor(private readonly radius: number) {
    this.show(DAYLIGHT);
  }

  /** Reads the light on `view`, the token's own, which lies somewhere in `root`. */
  follow(view: Container, root: Container): void {
    const lights = lightsOver(root);
    if (!lights) {
      if (this.lights) this.show(DAYLIGHT);
      this.lights = null;
      return;
    }
    const { tx, ty, a, b } = placeIn(root, view);
    if (lights === this.lights && tx === this.x && ty === this.y) return;
    [this.lights, this.x, this.y] = [lights, tx, ty];
    this.show(lightOn(lights, { x: tx, y: ty }, this.radius * Math.hypot(a, b)));
  }

  private show({ sun, fall, lamps: [first, second] }: TokenLight): void {
    const { uFall, uLamps, uShares, uHueA, uHueB } = this.group.uniforms;
    uFall.set(fall);
    uLamps.set([first?.x ?? 0, first?.y ?? 0, second?.x ?? 0, second?.y ?? 0]);
    uShares.set([sun, first?.share ?? 0, second?.share ?? 0]);
    if (first) uHueA.set(first.colour);
    if (second) uHueB.set(second.colour);
    this.group.update();
  }
}
