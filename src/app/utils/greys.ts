/**
 * Draws `picture` over the whole of `context` in greys, keeping its light and dark: a colour multiplied into it, by
 * whoever draws it or here (`colour`), keeps its own proportions. `token-portrait-look.scss` takes the colour out of a
 * portrait's ring by the same blend.
 */
export function drawInGreys(context: CanvasRenderingContext2D, picture: CanvasImageSource, width: number, height: number, colour: string | null = null): void {
  context.globalCompositeOperation = 'copy';
  context.drawImage(picture, 0, 0, width, height);
  context.globalCompositeOperation = 'saturation';
  context.fillStyle = '#808080';
  context.fillRect(0, 0, width, height);
  if (colour !== null) {
    context.globalCompositeOperation = 'multiply';
    context.fillStyle = colour;
    context.fillRect(0, 0, width, height);
  }
  // The fills also covered what the picture leaves empty.
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(picture, 0, 0, width, height);
}
