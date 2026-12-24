/**
 * Expendable token resources (HP, STR, Stress, ammunition…) defined per
 * collection. A token stores one value per definition key.
 */

/**
 * How a resource counts: `drains` starts full and goes down, `fills` starts at 0 and goes up. `static` does not
 * count at all: a value that stays as its statblock gives it, such as an armour class, shown as that one number.
 */
export type ResourceDirection = 'drains' | 'fills' | 'static';

export interface ResourceDefinition {
  /** Stable id derived from the name at creation; tokens key their values by it. Never renamed. */
  key: string;
  name: string;
  /** Statblock field (dotted path) that supplies the maximum, e.g. `hp`, `stats.0`, `resources.mana`. */
  field: string;
  direction: ResourceDirection;
  /** `#rrggbb`. */
  color: string;
  /** Spent (0 when draining, max when filling) marks the token defeated. */
  defeatedWhenSpent?: boolean;
  /** Players see it on every token. Read whose tokens they see it on with `playerAudience`. */
  visibleToPlayers: boolean;
  /**
   * Players see it only on the tokens of this side (`sideOf`), or each player only on their `own`, stored only beside `visibleToPlayers: false`
   * so that an Atlas without it hides the resource. Set it with `withPlayerAudience`.
   */
  visibleOnSide?: 'players' | 'opponents' | 'own';
  /**
   * The socket it takes on a token, 0 to `MAX_RESOURCES - 1`: two bars, two wheels on the right, two on the left.
   * Without one it takes the first free socket in list order. Read sockets through `slottedResources`.
   */
  slot?: number;
}

/** `current` counts in the resource's direction: remaining when draining, used when filling. A static value is its `max`. */
export interface ResourceValue {
  current: number;
  max: number;
}

/**
 * Who looks at a token's resources: the GM, players at large (`playerAudience` decides), or the
 * player who plays the token as their character, who sees all of its own values.
 */
export type ResourceViewer = 'dm' | 'player' | 'owner';

/** Supplies the resource definitions of the collection a map belongs to. */
export type ResourceDefsProvider = () => readonly ResourceDefinition[];

/** A token has this many sockets, so it shows at most this many resources. */
export const MAX_RESOURCES = 6;
/** The first slots are bars below the token; the rest are wheels beside it (two on its right, two on its left), shown on hover and selection. */
export const BAR_SLOTS = 2;

export type ResourceShape = 'bar' | 'wheel';

export interface VisibleResource {
  definition: ResourceDefinition;
  value: ResourceValue;
  /** Place in the collection's list, which decides the shape. */
  slot: number;
}

/** The reading of a number no rules track: one a statblock keeps, whose way of counting nobody has said. */
export const UNTRACKED = 'untracked';

/** How rules read a resource: which way it counts and the statblock field that gives its maximum, as `drains:hp` (`readingOf`). */
export type Reading = `${ResourceDirection}:${string}` | typeof UNTRACKED;

/** A value with whether its maximum was set by hand. */
export interface HeldValue extends ResourceValue {
  maxByHand?: true;
}

/** A resource's values, one for each reading (`otherReadings.ts`). */
export type ReadingValues = { [reading in Reading]?: HeldValue };

/** The part of a token that holds resources. */
export interface ResourceHolder {
  resources?: Record<string, ResourceValue> | undefined;
  /** Keys whose maximum was set by hand and no longer follows the statblock. */
  overriddenMax?: string[] | undefined;
  /** What it holds by the readings that do not apply now. */
  otherReadings?: Record<string, ReadingValues> | undefined;
  /**
   * Where `resources` is not by the reading of the map's collection: that one as the token last heard of it, and the one
   * it is by; `alike` where the two are names of one field on this creature's statblock. Never in a file.
   */
  shownReadings?: Record<string, { home: Reading; shown: Reading; alike?: true }> | undefined;
}
