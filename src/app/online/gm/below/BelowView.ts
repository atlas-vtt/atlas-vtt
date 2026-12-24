import type { AssetRef, SharedBelowView } from '../../protocol/index.ts';
import { imageWorldRect } from '../../../grid/mapStretch';
import type { LevelArt } from '../../../levels/artRaster';
import type { ArtFloors } from '../../../levels/levelSurfaces';
import { levelImagePlacement } from '../../../levels/levelAlignment';
import { levelBackground, levelForeground } from '../../../levels/levelEdits';
import { VIEWED, type LevelStack } from '../../../levels/levelStack';
import { viewedLevelId } from '../../../levels/sceneLevels';
import { BelowLayout } from '../../../pixi/lighting/levels/belowLayout';
import { ASSET_USES, type AssetStoring } from '../assets/assetUses.ts';
import type { SceneState } from '../atlasView.ts';
import type { MapSize } from '../moveCheck.ts';
import type { BelowPictures, DrawnFloor } from './belowPicture.ts';
import { ShownBelow, shownStack } from './shownBelow.ts';

/** A floor below as players are told of it: which level it is, where the openings show it, and its world. */
export interface FloorBelow {
  readonly level: string;
  readonly shown: ShownBelow;
  readonly size: MapSize;
}

/** What lies below a floor's open parts, once its picture is drawn and handed to the store. */
export interface FloorsBelow {
  readonly view: SharedBelowView;
  readonly floors: readonly FloorBelow[];
}

/** Whether two stacks open the same places to the same levels. */
function sameOpenings(a: LevelStack | null, b: LevelStack | null): boolean {
  if (a === null || b === null) return a === b;
  return a.grid.width === b.grid.width && a.grid.height === b.grid.height && a.levels.join() === b.levels.join()
    && JSON.stringify(a.box) === JSON.stringify(b.box) && a.cells.length === b.cells.length && a.cells.every((cell, at) => cell === b.cells[at]);
}

export interface BelowViewPorts {
  readonly pictures: BelowPictures;
  readonly stored?: AssetStoring | undefined;
  randomId(): string;
  /** What players see below changed: `current` is another. */
  changed(): void;
}

/**
 * What the open parts of one floor show of the floors below it, for every player who stands on it: the openings as
 * the GM's own map lays them (`BelowLayout`, `SceneLevel.sees` among it) and one picture of what lies there, drawn
 * and stored in the background. It is worked out anew only when the maps, their places or the openings change, and
 * players see nothing below from the moment they do until the new picture is there: an opening the GM closes is
 * closed at once.
 */
export class BelowView {
  private readonly layout: BelowLayout;
  /** The maps read so far by path; null for one that cannot be read. */
  private readonly arts = new Map<string, LevelArt | null>();
  private laid: { readonly stack: LevelStack | null; readonly drawn: string } = { stack: null, drawn: '[]' };
  private below: FloorsBelow | null = null;
  private refs: readonly AssetRef[] = [];
  private last: { readonly state: SceneState; readonly map: MapSize } | null = null;
  private stopped = false;
  /** The random id players know each floor by, by its level. */
  private readonly ids = new Map<string, string>();

  constructor(private readonly ports: BelowViewPorts) {
    this.layout = new BelowLayout(async (background, gridSize) => {
      try {
        const art = await ports.pictures.levelArt(background, gridSize);
        this.arts.set(background ?? '', art);
        return art;
      } catch (error) {
        this.arts.set(background ?? '', null);
        throw error;
      }
    }, () => {
      if (this.last !== null && !this.stopped) this.follow(this.last.state, this.last.map);
    });
  }

  /** Whether a level's map holds floor at a point, as the openings are laid: a token put down where it does not falls. */
  readonly artFloors: ArtFloors = (level, point) => this.layout.artFloorAt(level, point);

  /** What players see below now; null while they see nothing there. */
  get current(): FloorsBelow | null {
    return this.below;
  }

  /** Follows the floor `state` shows, whose map is `map` large. */
  follow(state: SceneState, map: MapSize | null): void {
    if (map === null) return this.lay(null, []);
    this.last = { state, map };
    const { stack } = this.layout.update(state, map);
    if (stack !== this.source) {
      const shown = shownStack(stack);
      // The same openings laid out again (another map was read, a level renamed) are the same ones.
      if (!sameOpenings(shown, this.shown)) this.shown = shown;
      this.source = stack;
    }
    const { shown } = this;
    const floors = (shown?.levels.slice(VIEWED + 1) ?? []).map((level): DrawnFloor & { readonly level: string } => ({
      level, background: levelBackground(state, level), roof: levelForeground(state, level), placement: levelImagePlacement(state, level),
    }));
    // Until every map is read the openings are not known: one that is no floor yet may turn out to be.
    const read = [levelBackground(state, viewedLevelId(state)), ...floors.map(({ background }) => background)].every((path) => this.arts.has(path ?? ''));
    this.lay(read ? shown : null, read ? floors : [], state.grid?.size);
  }

  /** The store may no longer keep what players were handed: the maps are read, drawn and handed again. */
  refreshAssets(): void {
    this.arts.clear();
    this.layout.reset();
    this.laid = { stack: null, drawn: '' };
    if (this.last !== null) this.follow(this.last.state, this.last.map);
  }

  stop(): void {
    this.stopped = true;
    this.lay(null, []);
  }

  /** The layout's stack last looked at, and what of it is shown. */
  private source: LevelStack | null = null;
  private shown: LevelStack | null = null;

  private lay(stack: LevelStack | null, floors: readonly (DrawnFloor & { readonly level: string })[], gridSize?: number): void {
    const drawn = JSON.stringify(floors);
    if (stack === this.laid.stack && drawn === this.laid.drawn) return;
    const laid = (this.laid = { stack, drawn });
    const had = this.below !== null;
    this.show(null, []);
    if (had) this.ports.changed();
    if (stack !== null) void this.draw(stack, floors, gridSize, () => this.laid === laid);
  }

  private async draw(stack: LevelStack, floors: readonly (DrawnFloor & { readonly level: string })[], gridSize: number | undefined, current: () => boolean): Promise<void> {
    const { stored, pictures } = this.ports;
    const { box, grid } = stack;
    if (stored === undefined || box === null) return;
    const picture = await pictures.draw({ stack, floors, gridSize });
    if (picture === null || !current()) return;
    const refs = await Promise.all([stored.refOf(picture.openings, 'image/png', ASSET_USES.below), stored.refOf(picture.picture.bytes, picture.picture.mime, ASSET_USES.below)]);
    const [openings, image] = refs;
    if (openings === null || image === null || openings === undefined || image === undefined || !current()) {
      for (const ref of refs) if (ref !== null) stored.release(ref);
      return;
    }
    const below = floors.map(({ level, background, placement }, at): FloorBelow => ({ level, shown: new ShownBelow(stack, at + VIEWED + 1), size: this.sizeOf(background, placement, grid) }));
    const view: SharedBelowView = {
      world: { width: grid.width, height: grid.height }, box: { x: box.x, y: box.y, columns: box.columns, rows: box.rows }, openings, picture: image,
      floors: below.map(({ level, size }) => ({ id: this.idOf(level), width: size.width, height: size.height })),
    };
    this.show({ view, floors: below }, [openings, image]);
    this.ports.changed();
  }

  private idOf(level: string): string {
    let id = this.ids.get(level);
    if (id === undefined) this.ids.set(level, (id = this.ports.randomId()));
    return id;
  }

  /** The world a floor's map fills; the openings' own world for one that cannot be read. */
  private sizeOf(background: string | null, placement: DrawnFloor['placement'], world: MapSize): MapSize {
    const art = this.arts.get(background ?? '');
    return art === undefined || art === null ? { width: world.width, height: world.height } : imageWorldRect(art, placement);
  }

  private show(below: FloorsBelow | null, refs: readonly AssetRef[]): void {
    for (const ref of this.refs) if (!refs.some(({ id }) => id === ref.id)) this.ports.stored?.release(ref);
    this.refs = refs;
    this.below = below;
  }
}
