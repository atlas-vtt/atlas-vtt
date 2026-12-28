import type { BookNestedMap, MapSign } from '../../protocol/index.ts';
import { foundPinKey } from '../pins/foundPinKey.ts';
import type { WorldMapSign } from './worldMapGate.ts';
import type { WorldMapFile } from './worldMapLevels.ts';

/** The log entries that tell who found the signs of a signed world map, on it and on the maps it leads into. */
export function foundIn(file: WorldMapFile | null): Set<string> {
  const signs = [...(file?.map.signs ?? []), ...(file?.map.maps ?? []).flatMap((map) => map.signs ?? [])];
  return new Set(signs.flatMap(({ found }) => found ?? []));
}

/** A world map with its signs, and who found each sign when it was signed, in order: it is signed anew where one is found since. */
interface Signed {
  readonly file: WorldMapFile;
  readonly found: readonly (string | null)[];
  readonly ticks: boolean;
}

/**
 * The readable pins of the world map as players are sent them: each on its map under an alias of its
 * own that stays while the table runs, with its face and the log entry that tells who found it, and
 * nothing of its note, as the table shares a readable pin (`ReadablePins`). A world map is signed once
 * while who found its signs stays the same, so it stays the same object. A sign a player opens is
 * found among those of the world map they were handed (`sign`).
 */
export class WorldMapSigns {
  private readonly aliases = new Map<string, string>();
  private readonly signed = new WeakMap<WorldMapFile, Signed>();
  /** The pins behind the aliases each signed world map shows, by that signed map. */
  private readonly shown = new WeakMap<WorldMapFile, ReadonlyMap<string, WorldMapSign>>();

  constructor(private readonly randomId: () => string) {}

  /** The world map with its signs, each found as `found` says (by `foundPinKey`), with a tick then where `ticks`; `file` itself where it has none. */
  of(file: WorldMapFile | null, found: ReadonlyMap<string, string>, ticks = true): WorldMapFile | null {
    if (file === null || file.signs.length === 0) return file;
    const finders = file.signs.map(({ sign }) => found.get(foundPinKey(sign.map, sign.pin)) ?? null);
    const known = this.signed.get(file);
    if (known !== undefined && known.ticks === ticks && known.found.every((finder, index) => finder === finders[index])) return known.file;
    const byMap = new Map<string | undefined, MapSign[]>();
    const shown = new Map<string, WorldMapSign>();
    file.signs.forEach(({ on, x, y, sign }, index) => {
      const id = this.alias(sign);
      shown.set(id, sign);
      const placed: MapSign = { id, x, y, ...(sign.icon !== undefined && { icon: sign.icon }), ...(sign.label !== undefined && { label: sign.label }), ...(sign.shownName !== undefined && { name: sign.shownName }), ...(!ticks && { unmarked: true as const }), found: finders[index] ?? null };
      const onMap = byMap.get(on);
      if (onMap === undefined) byMap.set(on, [placed]);
      else onMap.push(placed);
    });
    const signed = (map: BookNestedMap): BookNestedMap => {
      const signs = byMap.get(map.id);
      return signs === undefined ? map : { ...map, signs };
    };
    const root = byMap.get(undefined);
    const maps = file.map.maps?.map(signed);
    const result: WorldMapFile = { ...file, map: { ...file.map, ...(maps !== undefined && { maps }), ...(root !== undefined && { signs: root }) } };
    this.signed.set(file, { file: result, found: finders, ticks });
    this.shown.set(result, shown);
    return result;
  }

  /** The GM's pin `file` (a world map as signed) shows as `alias`; null for any other. */
  sign(file: WorldMapFile, alias: string): WorldMapSign | null {
    return this.shown.get(file)?.get(alias) ?? null;
  }

  private alias(sign: WorldMapSign): string {
    const key = foundPinKey(sign.map, sign.pin);
    let alias = this.aliases.get(key);
    if (alias === undefined) {
      alias = this.randomId();
      this.aliases.set(key, alias);
    }
    return alias;
  }
}
