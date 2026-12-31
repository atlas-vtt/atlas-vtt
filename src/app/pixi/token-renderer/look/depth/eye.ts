import { Matrix, Point, UniformGroup, type Container, type Renderer } from 'pixi.js';
import { getDomHost } from '../../../../host/dom';

/** `uEye`: where the view looks straight down, in the coordinates of the tokens' render group, and one over half its shorter side there. */
export interface Eye {
  readonly group: UniformGroup;
  /** Reads the view `renderer` is about to draw. */
  look(renderer: Renderer): void;
}

const placed = new Matrix();
const centre = new Point();
const looked = new Point();

/** How `root` lies in the picture being drawn: PIXI works its own matrices out only after `onRender`. */
function placeOf(root: Container): Matrix {
  placed.identity();
  for (let at: Container | null = root; at; at = at.parent) {
    // What is being drawn stands without a parent meanwhile, where the picture wants it: a thumbnail's lies elsewhere than on the screen.
    if (!at.parent && at.renderGroup) {
      placed.prepend(at.renderGroup.localTransform);
      break;
    }
    at.updateLocalTransform();
    placed.prepend(at.localTransform);
  }
  return placed;
}

const eyes = new WeakMap<Container, Eye>();
const fromAbove = new WeakSet<Container>();

/**
 * Shows the tokens of `root`'s render group from straight above, wherever its picture's middle is: for a picture drawn
 * once and kept while the view pans over it, whose tokens could only lean toward a middle nobody looks from.
 */
export const seenFromAbove = (root: Container): void => { fromAbove.add(root); };

/**
 * The eye over the tokens of `root`'s render group, one for all of them: a pan writes three numbers once, not something
 * for every token, and each picture of the view (the GM's, the player window's) has them of its own frame.
 */
export function eyeOver(root: Container): Eye {
  const known = eyes.get(root);
  if (known) return known;
  // Parallax is what reduced motion is asked for: every token is then seen from straight above.
  const calm = getDomHost().mainDocument().defaultView?.matchMedia('(prefers-reduced-motion: reduce)');
  const group = new UniformGroup({ uEye: { value: new Float32Array(3), type: 'vec3<f32>' } });
  const eye: Eye = {
    group,
    look: (renderer) => {
      // In the view's points, as its containers lie: `size` counts pixels, twice as many on a sharp screen.
      const { width, height } = renderer.renderTarget.rootRenderTarget;
      const place = placeOf(root);
      centre.set(width / 2, height / 2);
      const { x, y } = place.applyInverse(centre, looked);
      const reach = calm?.matches || fromAbove.has(root) ? 0 : (Math.hypot(place.a, place.b) * 2) / Math.min(width, height);
      const value = group.uniforms.uEye;
      if (value[0] === Math.fround(x) && value[1] === Math.fround(y) && value[2] === Math.fround(reach)) return;
      value[0] = x;
      value[1] = y;
      value[2] = reach;
      group.update();
    },
  };
  eyes.set(root, eye);
  return eye;
}
