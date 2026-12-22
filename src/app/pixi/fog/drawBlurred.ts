/** A blurred drawing of one canvas onto another that looks alike in every browser. */
import { getDomHost } from '../../host/dom';

/** How this browser's canvas blurs what it draws: by its filter, by the shadow of what is drawn, or not at all. */
type BlurWay = 'filter' | 'shadow' | 'none';

let way: BlurWay | null = null;

/**
 * Draws only the shadow of `source`: the source itself lies past the canvas's right edge. A shadow's
 * deviation is half its `shadowBlur`, so the shadow of opaque black is what `blur(${blur}px)` draws of it.
 */
function drawShadow(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, x: number, y: number, blur: number): void {
  const away = ctx.canvas.width + source.width + Math.abs(x);
  ctx.shadowColor = 'rgba(0, 0, 0, 1)';
  ctx.shadowBlur = 2 * blur;
  ctx.shadowOffsetX = away;
  ctx.shadowOffsetY = 0;
  ctx.drawImage(source, x - away, y);
}

/**
 * Whether a shadow really comes out as the blurred source: solid inside, half through at the edge, nothing
 * beyond. A browser that drew it otherwise would leave the fog open, so its fog keeps a hard edge.
 */
function shadowBlurs(): boolean {
  const [side, blur] = [32, 2];
  const create = (): CanvasRenderingContext2D | null => getDomHost().createCanvas(undefined, { width: side, height: side }).getContext('2d');
  const source = create();
  const target = create();
  if (!source || !target) return false;
  source.fillStyle = 'rgba(0, 0, 0, 1)';
  source.fillRect(0, 0, side / 2, side);
  drawShadow(target, source.canvas, 0, 0, blur);
  const { data } = target.getImageData(0, side / 2, side, 1);
  const alpha = (x: number): number => data[x * 4 + 3]!;
  const edge = (alpha(side / 2 - 1) + alpha(side / 2)) / 2;
  return alpha(side / 4) >= 254 && Math.abs(edge - 127.5) < 16 && alpha(side - 4) === 0;
}

/** Safari's canvas has no filter: the property is asked for on a context nothing was set on yet, since setting it there only makes one. */
function blurWay(ctx: CanvasRenderingContext2D): BlurWay {
  if (way === null) way = 'filter' in ctx ? 'filter' : shadowBlurs() ? 'shadow' : 'none';
  return way;
}

/**
 * Draws `source`, which holds opaque black alone, at (`x`, `y`) of `ctx` blurred by a deviation of `blur`
 * canvas pixels: the same fade whether or not the browser's canvas has a filter. The caller restores `ctx`.
 */
export function drawBlurred(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, x: number, y: number, blur: number): void {
  const by = blurWay(ctx);
  if (by === 'shadow') return drawShadow(ctx, source, x, y, blur);
  if (by === 'filter') ctx.filter = `blur(${blur}px)`;
  ctx.drawImage(source, x, y);
}

/** Asks the browser again how it blurs: for tests, which take its filter away. */
export function forgetBlurWay(): void {
  way = null;
}
