import { MAX_LOOKS, MAX_SHARED_RINGS, type SharedLook, type SharedLooks, type SharedRing } from '../../protocol/index.ts';
import type { ShownLook } from '../../../tokenLooks/shownLook';
import type { PictureOf } from './lookPictures.ts';
import { lookParts, type LookParts } from './sharedLook.ts';

interface Named {
  /** What it names, as text (`names`). */
  readonly key: string;
  readonly look: SharedLook;
  readonly ring?: { readonly name: string; readonly key: string; readonly ring: SharedRing };
}

/** Names kept at most between two lists; past them only those the last list named are kept. */
const MAX_NAMES = 4096;

/** A name's length: random enough among a table's few hundred, short since every token wearing a look repeats it. */
const NAME_LENGTH = 12;

/** A token as a list carries it: the name of the look it wears, and its colour beside it (`SharedToken.lookColour`). */
interface Wearer {
  readonly look?: string;
  readonly lookColour?: string;
}

/** `token` without its look's name, and so without the colour that goes with it. */
function plain<T extends Wearer>(token: T): T {
  const { look, lookColour, ...rest } = token;
  return look === undefined && lookColour === undefined ? token : (rest as T);
}

/**
 * The looks the tokens of one share wear, as players are sent them: each look and each own ring once, under a random
 * name that stays while it stays the same, so a token that keeps its look keeps its entry and a new colour (the
 * token's own) changes nothing here. A look is named once its pictures are read; until then its tokens wear none.
 */
export class LookTable {
  /** Names by what they name, as text, and the other way round. */
  private names = new Map<string, string>();
  private keys = new Map<string, string>();
  private named = new Map<string, Named>();
  /** The name of each look worked out, null for a plain one, until the pictures go another way. */
  private resolved = new WeakMap<ShownLook, string | null>();

  constructor(private readonly randomId: () => string, private readonly pictureOf: PictureOf) {}

  /** The name of the look a token wears; undefined for one drawn as Atlas always drew it and while its pictures are being read. */
  nameOf(look: ShownLook): string | undefined {
    let name = this.resolved.get(look);
    if (name === undefined) {
      const parts = lookParts(look, this.pictureOf);
      if (parts === 'pending') return undefined;
      name = parts === 'plain' ? null : this.name(parts);
      this.resolved.set(look, name);
    }
    return name ?? undefined;
  }

  /** `tokens` and the table of the looks they name (`tableOf`), each token wearing none whose look is not in it. */
  share<T extends Wearer>(tokens: readonly T[]): { readonly tokens: T[]; readonly table: SharedLooks } {
    const { table, wear } = this.tableOf(tokens);
    return { tokens: tokens.map(wear), table };
  }

  /**
   * The table of the looks `tokens` name, and only those, at most `MAX_LOOKS` and `MAX_SHARED_RINGS`, with what takes
   * the name off a token whose look is past them. A table without a look is no table at all, as an older GM sends.
   */
  tableOf<T extends Wearer>(tokens: readonly T[]): { readonly table: SharedLooks; readonly wear: (token: T) => T } {
    const looks: Record<string, SharedLook> = {};
    const rings: Record<string, SharedRing> = {};
    let ringCount = 0;
    const used = [...new Set(tokens.flatMap(({ look }) => (look === undefined ? [] : [look])))].sort();
    if (this.names.size > MAX_NAMES) this.keepOnly(used);
    for (const name of used) {
      const named = this.named.get(name);
      if (named === undefined || Object.keys(looks).length >= MAX_LOOKS) continue;
      if (named.ring && !Object.hasOwn(rings, named.ring.name)) {
        if (ringCount >= MAX_SHARED_RINGS) continue;
        rings[named.ring.name] = named.ring.ring;
        ringCount += 1;
      }
      looks[name] = named.look;
    }
    return {
      table: used.length === 0 ? {} : { ...(ringCount > 0 && { rings }), looks },
      wear: (token) => (token.look === undefined || Object.hasOwn(looks, token.look) ? token : plain(token)),
    };
  }

  /** Forgets how looks were worked out: their pictures are read again, another way where the store hands them so now. Names stay. */
  clear(): void {
    this.resolved = new WeakMap();
  }

  /**
   * Forgets every name but those of the looks `worn` names and their rings, all of them together: a look worked out
   * before is worked out again, and one still worn keeps its name, so a name never changes while it is in use.
   */
  private keepOnly(worn: readonly string[]): void {
    const kept = worn.flatMap((name) => {
      const entry = this.named.get(name);
      return entry === undefined ? [] : [entry];
    });
    const keys = kept.flatMap((entry): [string, string][] => [[entry.key, this.names.get(entry.key)!], ...(entry.ring ? [[entry.ring.key, entry.ring.name] as [string, string]] : [])]);
    this.names = new Map(keys);
    this.keys = new Map(keys.map(([key, name]) => [name, key]));
    this.named = new Map(kept.map((entry) => [this.names.get(entry.key)!, entry]));
    this.resolved = new WeakMap();
  }

  private name(parts: LookParts): string {
    const ringKey = `ring ${JSON.stringify(parts.ring)}`;
    const ring = parts.ring === null || typeof parts.ring === 'string' ? null : { name: this.nameFor(ringKey), key: ringKey, ring: parts.ring };
    const look: SharedLook = { ring: ring === null ? (parts.ring as string | null) : ring.name, ...parts.rest };
    const key = `look ${JSON.stringify(look)}`;
    const name = this.nameFor(key);
    this.named.set(name, { key, look, ...(ring && { ring }) });
    return name;
  }

  private nameFor(key: string): string {
    let name = this.names.get(key);
    if (name === undefined) {
      do name = this.randomId().slice(-NAME_LENGTH);
      while (this.keys.has(name));
      this.names.set(key, name);
      this.keys.set(name, key);
    }
    return name;
  }
}
