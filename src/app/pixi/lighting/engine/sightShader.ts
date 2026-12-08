import { SENSE_FADE } from '../../../lighting/lightingConstants';
import { FADE_GLSL, GLSL_VERSION } from './glsl';
import { WEDGE_GLSL } from './wedges';

export const sightVertex = `${GLSL_VERSION}
in vec2 aPosition;
out vec2 vWorld;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vWorld = aPosition;
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

// Inside the polygon; each wedge (corner a, edge e, side, angle phi) fades sight from 0 on the
// shadow edge to 1 at its inner side, following the viewer's round footprint. A sense with a range
// (`uFade`: its origin and range, a range of 0 for none) fades over the last `SENSE_FADE` of it to
// nothing at its edge, as a light fades within its dim radius (`FADE_GLSL`). A polygon clipped to a
// vision cone (`uCone`: its facing as a unit vector, half its angle, the radius of the viewer's own
// space; half an angle of π or more is none) fades towards the cone's sides over `uConeFade`
// radians inside them, as a beam fades inside its cone, and its own space stays seen all around.
// Only ever lowers: the polygon ends on the rule's edges and nothing is drawn past them.
export const sightFragment = `${GLSL_VERSION}
in vec2 vWorld;
uniform vec4 uChannel;
uniform vec3 uFade;
uniform vec4 uCone;
uniform float uConeFade;
out vec4 finalColor;
${WEDGE_GLSL}
${FADE_GLSL}
void main() {
  float seen = 1.0;
  if (uFade.z > 0.0) seen = fadeOf((uFade.z - distance(vWorld, uFade.xy)) / (uFade.z * ${SENSE_FADE.toFixed(4)}));
  if (uCone.z < 3.14159) {
    vec2 v = vWorld - uFade.xy;
    float d = length(v);
    float inside = uCone.z - acos(clamp(dot(v, uCone.xy) / max(d, 1e-4), -1.0, 1.0));
    if (d > uCone.w) seen *= fadeOf(inside / uConeFade);
  }
  finalColor = uChannel * wedgeShare(vWorld, uFade.xy, seen, 0.0);
}`;
