import type { RenderedImage } from '../../source/pdfTypes';

interface Layer {
  readonly image: RenderedImage;
  readonly visible: number;
  readonly soft: boolean;
  readonly detail: number;
}

// A wash can have a fully opaque core. Compare the energy of sharp changes inside the
// artwork, weighting by coverage so that stray RGB in transparent pixels contributes nothing.
export function layerOf(image: RenderedImage): Layer {
  const { width, rgba } = image;
  let visible = 0;
  let solid = 0;
  let soft = 0;
  let detail = 0;
  const change = (a: number, b: number): number => {
    const coverage = Math.min(rgba[a]!, rgba[b]!);
    const contrast = Math.max(
      Math.abs(rgba[a - 1]! - rgba[b - 1]!),
      Math.abs(rgba[a - 2]! - rgba[b - 2]!),
      Math.abs(rgba[a - 3]! - rgba[b - 3]!),
    );
    return (coverage * contrast) ** 2;
  };
  for (let at = 3; at < rgba.length; at += 4) {
    const alpha = rgba[at]!;
    if (alpha <= 8) continue;
    visible++;
    if (alpha >= 208) solid++;
    if (alpha < 144) soft++;
    if (at >= width * 4) detail += change(at, at - width * 4);
    if (at % (width * 4) > 3) detail += change(at, at - 4);
  }
  return { image, visible, soft: solid < visible * 0.02 && soft > visible * 0.75, detail: detail / Math.max(1, visible) };
}

function overlap(layer: Layer, figure: Layer): number {
  const a = layer.image.rgba;
  const b = figure.image.rgba;
  let shared = 0;
  for (let at = 3; at < a.length; at += 4) if (a[at]! > 8 && b[at]! > 32) shared++;
  return shared;
}

/** A detailed silhouette on a broad wash can have a larger canvas but less painted area.
 * Require twice the local contrast before overruling the fit of the two pictures. */
export function overWash(figure: Layer, wash: Layer): boolean {
  return !figure.soft && figure.visible < wash.visible && figure.detail > 4 * wash.detail
    && overlap(figure, wash) > figure.visible / 2;
}

export function softLayer(layer: Layer, figure: Layer, behind: boolean): boolean {
  return layer.soft && !(behind && overWash(figure, layer)) && overlap(layer, figure) > layer.visible * 0.1;
}
