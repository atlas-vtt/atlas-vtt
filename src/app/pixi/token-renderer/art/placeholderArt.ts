import { Texture } from 'pixi.js';
import { textureCanvas } from '../../utils/textureCanvas';

/** A walnut disc for tokens without art, drawn on a canvas (`textureCanvas`: a render texture comes back blank after a GPU process crash). */
export function drawPlaceholderArt(): Texture | null {
  const size = 100;
  const radius = size / 2;
  const drawn = textureCanvas(size, size);
  if (!drawn) return null;
  const { canvas, context } = drawn;
  context.fillStyle = '#8b6f47';
  context.beginPath();
  context.arc(radius, radius, radius, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = 'rgba(160, 130, 109, 0.5)';
  context.beginPath();
  context.arc(radius, radius, radius * 0.8, 0, Math.PI * 2);
  context.fill();
  return Texture.from(canvas);
}
