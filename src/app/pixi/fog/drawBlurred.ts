/** A blurred drawing of one canvas onto another that looks alike in every browser. */
import { getDomHost } from '../../host/dom';

/** How this browser's canvas blurs what it draws: by its filter, by the shadow of what is drawn, or not at all. */
type BlurWay = 'filter' | 'shadow' | 'none';
type Draw = (ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, x: number, y: number, blur: number) => void;

let way: BlurWay | null = null;

/** The widest deviation asked of a shadow: past twice this `shadowBlur`, WebKit has drawn shadows narrower than asked. */
const MAX_SHADOW = 4;
/** How far a blur reaches, in deviations; past it nothing of it is left. */
const REACH = 3.5;

/** A canvas to draw on aside; null where the browser gives none now, as a phone does that has too many. */
const canvasContext = (width: number, height: number): CanvasRenderingContext2D | null => getDomHost().createCanvas(undefined, { width, height }).getContext('2d');

const drawFiltered: Draw = (ctx, source, x, y, blur) => {
  ctx.filter = `blur(${blur}px)`;
  ctx.drawImage(source, x, y);
};

/**
 * Draws only the shadow of `source`: the source itself lies past the canvas's left edge. A shadow's
 * deviation is half its `shadowBlur`, so the shadow of opaque black is what `blur(${blur}px)` draws of it.
 */
const drawShadow: Draw = (ctx, source, x, y, blur) => {
  const away = ctx.canvas.width + source.width + Math.abs(x);
  ctx.shadowColor = 'rgba(0, 0, 0, 1)';
  ctx.shadowBlur = 2 * blur;
  ctx.shadowOffsetX = away;
  ctx.shadowOffsetY = 0;
  ctx.drawImage(source, x - away, y);
};

/** `source` at half its size, each pixel the mean of the four it stands for. */
function halved(source: HTMLCanvasElement): HTMLCanvasElement | null {
  const half = canvasContext(Math.ceil(source.width / 2), Math.ceil(source.height / 2));
  half?.drawImage(source, 0, 0, source.width / 2, source.height / 2);
  return half?.canvas ?? null;
}

/** `drawShadow` for any deviation: a wide one is drawn small, where it is a narrow one, and enlarged; with a hard edge where that cannot be. */
const drawShadowed: Draw = (ctx, source, x, y, blur) => {
  let picture: HTMLCanvasElement | null = source;
  let scale = 1;
  for (; picture !== null && blur / scale > MAX_SHADOW; scale *= 2) picture = halved(picture);
  if (scale === 1) return drawShadow(ctx, source, x, y, blur);
  const room = Math.ceil(REACH * MAX_SHADOW);
  const fade = picture && canvasContext(picture.width + 2 * room, picture.height + 2 * room);
  if (picture === null || fade === null) return void ctx.drawImage(source, x, y);
  drawShadow(fade, picture, room, room, blur / scale);
  ctx.drawImage(fade.canvas, x - room * scale, y - room * scale, fade.canvas.width * scale, fade.canvas.height * scale);
};

/**
 * Whether `draw` really blurs: solid inside, half through at the edge and fading around it, nothing beyond. A
 * browser that drew it otherwise would leave the fog open, or its edge hard without a word. Null where it cannot be tried now.
 */
function blurs(draw: Draw): boolean | null {
  const [side, blur] = [32, 2];
  const source = canvasContext(side, side);
  const target = canvasContext(side, side);
  if (source === null || target === null) return null;
  source.fillStyle = 'rgba(0, 0, 0, 1)';
  source.fillRect(0, 0, side / 2, side);
  draw(target, source.canvas, 0, 0, blur);
  const { data } = target.getImageData(0, side / 2, side, 1);
  const alpha = (x: number): number => data[x * 4 + 3]!;
  const [inside, outside] = [alpha(side / 2 - 1), alpha(side / 2)];
  return alpha(side / 4) >= 254 && inside < 250 && outside > 5 && Math.abs((inside + outside) / 2 - 127.5) < 16 && alpha(side - 4) === 0;
}

/** Safari's canvas has no filter: the property is asked for on a context nothing was set on yet, since setting it there only makes one. */
function blurWay(ctx: CanvasRenderingContext2D): BlurWay {
  if (way !== null) return way;
  const filters = 'filter' in ctx && blurs(drawFiltered);
  const shadows = filters === false && blurs(drawShadow);
  // Nothing to try it on now: it is asked again with the next fog.
  if (filters === null || shadows === null) return 'none';
  way = filters ? 'filter' : shadows ? 'shadow' : 'none';
  return way;
}

/**
 * Draws `source`, which holds opaque black alone, at (`x`, `y`) of `ctx` blurred by a deviation of `blur`
 * canvas pixels: the same fade whether or not the browser's canvas has a filter. The caller restores `ctx`.
 */
export function drawBlurred(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, x: number, y: number, blur: number): void {
  const by = blurWay(ctx);
  if (by === 'shadow') drawShadowed(ctx, source, x, y, blur);
  else if (by === 'filter') drawFiltered(ctx, source, x, y, blur);
  else ctx.drawImage(source, x, y);
}

/** Asks the browser again how it blurs: for tests, which take its filter away. */
export function forgetBlurWay(): void {
  way = null;
}
