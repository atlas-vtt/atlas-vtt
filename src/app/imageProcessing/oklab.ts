/**
 * OKLab, a perceptual colour space: equal distances look about equally
 * different, and its L is lightness as the eye sees it. Pure, so it runs in the
 * image workers and in tests alike.
 */

export type Lab = readonly [number, number, number];
export type Rgb = readonly [number, number, number];

/** sRGB bytes to linear light, one entry per byte value. */
const LINEAR = Float32Array.from({ length: 256 }, (_, byte) => {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});

const encode = (linear: number): number => {
  const value = Math.min(1, Math.max(0, linear));
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
};

const decode = (value: number): number => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

function labOfLinear(r: number, g: number, b: number): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab of an sRGB colour given as bytes. */
export function labOfBytes(r: number, g: number, b: number): Lab {
  return labOfLinear(LINEAR[r & 255] ?? 0, LINEAR[g & 255] ?? 0, LINEAR[b & 255] ?? 0);
}

/**
 * The OKLab distance of sRGB byte colours from `key`, without allocating per
 * call: it runs once for every pixel of a large image.
 */
export function distanceFrom(key: Lab): (r: number, g: number, b: number) => number {
  const [kL, ka, kb] = key;
  return (r, g, b) => {
    const lr = LINEAR[r & 255] ?? 0;
    const lg = LINEAR[g & 255] ?? 0;
    const lb = LINEAR[b & 255] ?? 0;
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    const dL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s - kL;
    const da = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s - ka;
    const db = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s - kb;
    return Math.sqrt(dL * dL + da * da + db * db);
  };
}

/** OKLab of an sRGB colour in [0, 1]. */
export function labOfRgb(rgb: Rgb): Lab {
  return labOfLinear(decode(rgb[0]), decode(rgb[1]), decode(rgb[2]));
}

/** Linear RGB of an OKLab colour, unclamped: a channel outside [0, 1] lies outside sRGB. */
function linearOfLab([L, a, b]: Lab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: Rgb): boolean => rgb.every((channel) => channel >= -1e-4 && channel <= 1 + 1e-4);

/**
 * The sRGB colour (in [0, 1]) of an OKLab colour. One outside sRGB loses
 * chroma until it fits, keeping its lightness and hue.
 */
export function rgbOfLab(lab: Lab): Rgb {
  let [L, a, b] = lab;
  L = Math.min(1, Math.max(0, L));
  let linear = linearOfLab([L, a, b]);
  for (let step = 0; step < 24 && !inGamut(linear); step++) {
    a *= 0.85;
    b *= 0.85;
    linear = linearOfLab([L, a, b]);
  }
  return [encode(linear[0]), encode(linear[1]), encode(linear[2])];
}

/** Euclidean distance of two OKLab colours. */
export function labDistance(a: Lab, b: Lab): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
