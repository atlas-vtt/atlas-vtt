import { TFile, type App } from 'obsidian';
import { readFogEdge, type FogEdge } from '../fog/fogEdge';
import { FOG_PICTURE_SIDE, shownFogLook, type FogLook } from '../fog/fogLook';
import { imageToWorld, imageWorldRect, type ImageSize, type MapStretch } from '../grid/mapStretch';
import { getDomHost } from '../host/dom';
import { showsAnything } from '../online/gm/book/floorShows.ts';
import { gatedWorldMap, type WorldMapLevel } from '../online/gm/book/worldMapGate.ts';
import { replayable, type PartlyCovered } from '../online/gm/book/worldMapVeil.ts';
import { vaultFileStamp } from '../online/gm/vaultImage.ts';
import { decodeImage, imageMimeType, type DecodedImage } from '../pixi/decodedImage';
import { fogArtRect } from '../pixi/fog/FogArt';
import { FogCanvasCompositor } from '../pixi/fog/FogCanvasCompositor';
import { MosaicCanvasService } from '../pixi/mosaicCanvas/MosaicCanvasService';
import type { FogBounds } from '../types/fogTypes';

/** A map with fog alone over part of it, or with nothing over it: what this picture can show as the table does. */
type DrawableMap = WorldMapLevel & { readonly veil?: PartlyCovered };

/**
 * Whether the map can be drawn as players see it. Fog over all of it leaves nothing to show, and a lit
 * scene shows by its light and by what each player explored, which only its own renderer draws: drawn
 * without them it would tell players of places they have not seen.
 */
function isDrawable(level: WorldMapLevel): level is DrawableMap {
  const { veil } = level;
  return veil === undefined || (veil.fog !== null && veil.memory === undefined && veil.light === undefined);
}

function fileAt(app: App, path: string): TFile | null {
  const file = app.vault.getAbstractFileByPath(path);
  return file instanceof TFile ? file : null;
}

/** Lays the map image on its world, turned and stretched as its scene draws it, on a canvas that shows `frame` of the world at `scale`. */
function drawImage(context: CanvasRenderingContext2D, image: ImageBitmap, size: ImageSize, stretch: MapStretch, frame: FogBounds, scale: number): void {
  const origin = imageToWorld({ x: 0, y: 0 }, size, stretch);
  const right = imageToWorld({ x: size.width, y: 0 }, size, stretch);
  const down = imageToWorld({ x: 0, y: size.height }, size, stretch);
  context.save();
  context.setTransform(
    ((right.x - origin.x) / size.width) * scale, ((right.y - origin.y) / size.width) * scale,
    ((down.x - origin.x) / size.height) * scale, ((down.y - origin.y) / size.height) * scale,
    (origin.x - frame.x) * scale, (origin.y - frame.y) * scale,
  );
  context.drawImage(image, 0, 0, size.width, size.height);
  context.restore();
}

/** The picture the scene's fog shows; null for plain fog, and where the picture is gone or broken. */
async function fogPicture(app: App, look: FogLook): Promise<{ image: DecodedImage; look: FogLook & { kind: 'picture' } } | null> {
  const shown = shownFogLook(look, (path) => fileAt(app, path) !== null);
  const file = shown.kind === 'picture' ? fileAt(app, shown.path) : null;
  if (shown.kind !== 'picture' || file === null) return null;
  try {
    return { image: await decodeImage(await app.vault.readBinary(file), imageMimeType(file.extension), FOG_PICTURE_SIDE), look: shown };
  } catch {
    return null;
  }
}

/** Covers `context`, a canvas that shows `frame` of the world, where the image lies, with the map's fog in its look; false where it cannot. */
async function drawFog(app: App, context: CanvasRenderingContext2D, veil: PartlyCovered, edge: FogEdge, frame: FogBounds): Promise<boolean> {
  const { width, height } = context.canvas;
  const fog = new FogCanvasCompositor(frame, undefined, undefined, undefined, { side: Math.max(width, height), pixels: Infinity });
  let picture: Awaited<ReturnType<typeof fogPicture>> = null;
  try {
    // A lost canvas can come back empty during an await. Draw and copy the mask in one turn.
    picture = await fogPicture(app, veil.look);
    fog.setEdgeWidth(edge.width, () => frame);
    if (!fog.composite(replayable(veil.fog))) return false;
    const canvas = fog.getCanvas();
    const fogContext = canvas.getContext('2d');
    if (!fogContext || fogContext.isContextLost()) return false;
    const pattern = picture && fogContext.createPattern(picture.image, 'repeat');
    if (picture && pattern) {
      // Laid as on the table: from the world's origin, the empty ground beside the image included
      const [x, y, artWidth, artHeight] = fogArtRect(picture.look.fit, { x: 0, y: 0, width: frame.x + frame.width, height: frame.y + frame.height }, picture.image);
      const scale = fog.getScale();
      pattern.setTransform(new DOMMatrix([(artWidth / picture.image.width) * scale, 0, 0, (artHeight / picture.image.height) * scale, (x - frame.x) * scale, (y - frame.y) * scale]));
      fogContext.globalCompositeOperation = 'source-atop';
      fogContext.fillStyle = pattern;
      fogContext.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(canvas, 0, 0, width, height);
    return !fogContext.isContextLost();
  } finally {
    if (picture?.image instanceof ImageBitmap) picture.image.close();
    fog.destroy();
  }
}

/** What each picture was drawn from. */
const drawnFrom = new WeakMap<HTMLCanvasElement, string>();

/**
 * The world map of the campaign being played, the first of several, as players may see it: its image
 * with its fog over it, `maxSide` pixels at most along its longer side. Null while no campaign is
 * played, and where it has no world map or none that can be drawn that way (`isDrawable`).
 * `previous` itself while it would come out the same: most changes of a campaign leave its map alone.
 */
export async function campaignMapPicture(app: App, maxSide: number, previous: HTMLCanvasElement | null = null): Promise<HTMLCanvasElement | null> {
  const tree = await gatedWorldMap();
  if (tree === null || tree === 'no-image') return null;
  const first = tree.worlds?.[0] ?? tree.root;
  const level = tree.levels.find(({ key }) => key === first);
  const file = level && fileAt(app, level.image);
  if (!level || !file || !isDrawable(level)) return null;
  const look = level.veil?.look;
  const fogArt = look?.kind === 'picture' ? vaultFileStamp(app, look.path) : null;
  const inputs = JSON.stringify([maxSide, vaultFileStamp(app, file.path), file.path, level.stretch, level.veil?.fog, look, fogArt, tree.fogEdge]);
  if (previous && drawnFrom.get(previous) === inputs) return previous;

  const service = MosaicCanvasService.forApp(app);
  const opened = await service.open(file);
  try {
    const size = { width: opened.pyramid.width, height: opened.pyramid.height };
    if (!showsAnything(level.veil, size, level.stretch, '')) return null;
    const world = imageWorldRect(size, level.stretch);
    const { x, y } = level.stretch.offset ?? { x: 0, y: 0 };
    const frame = { x, y, width: world.width - x, height: world.height - y };
    // Never larger than the image itself, which a floor may show smaller than it is
    const scale = Math.min(Math.max(1, size.width / frame.width, size.height / frame.height), maxSide / Math.max(frame.width, frame.height));
    const canvas = getDomHost().createCanvas(undefined, { width: Math.max(1, Math.round(frame.width * scale)), height: Math.max(1, Math.round(frame.height * scale)) });
    const context = canvas.getContext('2d');
    if (!context) return null;
    const image = await service.overview(opened.handle, maxSide);
    try {
      drawImage(context, image, size, level.stretch, frame, scale);
    } finally {
      image.close();
    }
    if (level.veil && !await drawFog(app, context, level.veil, tree.fogEdge ?? readFogEdge(undefined), frame)) return null;
    drawnFrom.set(canvas, inputs);
    return canvas;
  } finally {
    service.close(opened.handle);
  }
}
