// Project velocity with the same camera as the die. The long axis of a
// streak follows its path, including the tilt of the table towards the viewer.
export const SPARK_VERTEX = /* glsl */ `
  uniform float uScale;
  attribute float aSize;
  attribute vec3 aTint;
  attribute float aFade;
  attribute vec3 aVelocity;
  attribute float aFlash;
  varying vec3 vTint;
  varying float vFade;
  varying vec2 vAxis;
  varying float vWidth;
  varying float vFlash;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float depth = max(0.001, -mv.z);
    vec3 speed = mat3(modelViewMatrix) * aVelocity;
    vec2 motion = speed.xy + mv.xy * speed.z / depth;
    float rate = length(motion);
    vAxis = rate > 0.001 ? motion / rate : vec2(1.0, 0.0);
    float pixels = uScale / depth;
    float width = max(3.0, aSize * pixels);
    gl_PointSize = width + min(0.46, rate * 0.048) * pixels * (1.0 - min(1.0, aFlash));
    gl_Position = aFade > 0.0 ? projectionMatrix * mv : vec4(2.0, 0.0, 0.0, 1.0);
    vWidth = width / gl_PointSize;
    vTint = aTint;
    vFlash = aFlash;
    vFade = aFade;
  }
`;

// Alpha coverage keeps the amber edges visible on light parchment.
export const SPARK_FRAGMENT = /* glsl */ `
  varying vec3 vTint;
  varying float vFade;
  varying vec2 vAxis;
  varying float vWidth;
  varying float vFlash;
  void main() {
    vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
    vec2 uv = vec2(dot(p, vAxis), dot(p, vec2(-vAxis.y, vAxis.x)));
    float a;
    float core;
    if (vFlash > 1.5) {
      float wash = dot(uv * vec2(1.5, 2.7), uv * vec2(1.5, 2.7));
      float glint = exp(-abs(uv.y) * 67.0 - abs(uv.x) * 4.2);
      core = glint + exp(-wash * 32.0);
      a = core + 0.51 * exp(-wash * 2.1);
    } else if (vFlash > 0.5) {
      float d = length(p);
      float flare = max(0.0, 1.0 - abs(uv.x)) * exp(-abs(uv.y) * 19.0);
      core = exp(-d * 14.0) + flare * flare;
      a = core + 0.59 * exp(-d * 5.2) + flare * 0.55;
    } else {
      float head = 0.52 * (1.0 - vWidth);
      float x = (uv.x - head) / (uv.x > head ? vWidth : 1.0 + head);
      float taper = 1.0 + min(x, 0.0) * (1.0 - vWidth);
      float d = length(vec2(x, uv.y / (vWidth * max(0.2, taper))));
      core = 1.0 - smoothstep(0.0, 0.37, d);
      a = core + 0.38 * (1.0 - smoothstep(0.0, 1.0, d));
    }
    float alpha = min(1.0, a) * vFade;
    if (alpha < 0.01) discard;
    vec3 glow = mix(vTint, vec3(1.0, 0.96, 0.76), min(1.0, core));
    gl_FragColor = vec4(glow, alpha);
  }
`;
