import { desiredSound } from '../../../sound/engine/desiredSound';
import { tracksFrom } from '../../../sound/engine/soundTimeline';
import type { TableSound } from '../../../sound/soundTypes';
import { ASSET_USES, type PlayOrder } from '../assets/assetUses.ts';
import type { Timers } from '../companionTimers.ts';
import type { SoundRefs } from './soundRefs.ts';
import { keysOfState } from './soundWire.ts';

/** How many tracks after what sounds now are near at hand: minutes of music. */
const NEXT_TRACKS = 3;
/** How many sounds near at hand must have a reference before players are told what plays. */
const FIRST_SOUNDS = 4;
/** How long a sound that could not be handed over (its copy not read, no salt yet) waits to be tried again; twice as long after each try that changed nothing. */
export const REFUSED_AGAIN_MS = 15_000;
const REFUSED_AGAIN_MAX_MS = 240_000;
/** How often players are told of the references a long list's later tracks got meanwhile. */
const TOLD_AGAIN_MS = 5_000;
/** How often it is looked at which tracks are near at hand now: a list moves on without a change of state. */
export const ORDER_AGAIN_MS = 10_000;

export interface PlayRefsPorts {
  readonly refs: SoundRefs;
  readonly timers: Timers;
  table(): TableSound;
  now(): number;
  /** Whether players are told of the table's sound now. */
  attached(): boolean;
  /** The state may be told, or told anew: more of it has a reference. */
  again(): void;
  /** What plays, by id: it goes up in that order. */
  playOrder(order: PlayOrder): void;
}

/** A state's keys by when players hear them. Of a sound that was stopped nothing is heard, nor of what is leaving once it is gone. */
export function heardFrom(table: TableSound, tableMs: number): PlayOrder {
  const all = keysOfState(table);
  if (table.silenced) return { now: [], next: [], later: all };
  const now = [...new Set(desiredSound(table, tableMs).voices.filter((voice) => voice.role !== 'out').map((voice) => voice.span.sound.key))];
  const coming = (table.music ? tracksFrom(table.music, tableMs).map((track) => track.key) : []).filter((key) => !now.includes(key));
  const next = [...new Set(coming)].slice(0, NEXT_TRACKS);
  return { now, next, later: [...new Set([...coming, ...all])].filter((key) => !now.includes(key) && !next.includes(key)) };
}

/**
 * The references of what plays. Players are told a state as soon as what they hear next has one; a long list's
 * later tracks are then only named, which reads nothing of a long file, and get theirs one after the other
 * behind it, so a list of hundreds starts as soon as one of a single track.
 */
export class PlayRefs {
  private following = false;
  private retry: number | null = null;
  private tries = 0;
  /** The state the tries are of. */
  private revision: number | null = null;
  private reorder: number | null = null;

  constructor(private readonly ports: PlayRefsPorts) {}

  /** Whether the state can be told now; where not, what it lacks is on its way and `again` follows. */
  ready(): boolean {
    const { refs } = this.ports;
    const { now, next, later } = this.heard();
    const near = [...now, ...next];
    const wanted = near.slice(0, FIRST_SOUNDS).filter((key) => !refs.settled(key));
    const unnamed = [...near.slice(FIRST_SOUNDS), ...later].filter((key) => !refs.named(key));
    if (wanted.length + unnamed.length === 0) return true;
    void Promise.all([...wanted.map((key) => this.ensure(key)), ...unnamed.map((key) => refs.name(key))]).then(() => {
      // Before the store answers their offer: else what was offered last would go up first.
      this.order();
      this.ports.again();
    });
    return false;
  }

  /** The state was told: its sounds go up in the order they are heard, and the later ones get their references. */
  told(): void {
    this.order();
    const { revision } = this.ports.table();
    if (revision !== this.revision) this.forgetTries(revision);
    const refused = this.keys().some((key) => this.ports.refs.known(key) === null);
    if (refused) this.tryAgainLater();
    void this.follow();
  }

  stop(): void {
    for (const timer of [this.retry, this.reorder]) if (timer !== null) this.ports.timers.clearTimer(timer);
    this.retry = null;
    this.reorder = null;
  }

  private heard(): PlayOrder {
    return heardFrom(this.ports.table(), this.ports.now());
  }

  private keys(): string[] {
    const { now, next, later } = this.heard();
    return [...now, ...next, ...later];
  }

  /** What plays goes by its place in the order, so it ranks as nothing yet until it has one. */
  private ensure(key: string): Promise<unknown> {
    return this.ports.refs.ensure(key, ASSET_USES.stagedAudio, true);
  }

  /** Says what goes up when, by the ids the sounds have or will have, and again as the list moves on. */
  private order(): void {
    if (!this.ports.attached()) return;
    const { now, next, later } = this.heard();
    const ids = (keys: readonly string[]): string[] => keys.map((key) => this.ports.refs.wireKey(key));
    this.ports.playOrder({ now: ids(now), next: ids(next), later: ids(later) });
    // Only a list that plays moves on
    if (next.length === 0 || later.length === 0 || this.reorder !== null) return;
    this.reorder = this.ports.timers.setTimer(() => {
      this.reorder = null;
      this.order();
    }, ORDER_AGAIN_MS);
  }

  /** Something else plays: what it lacks is tried again as soon as anything is. */
  private forgetTries(revision: number): void {
    this.revision = revision;
    this.tries = 0;
    if (this.retry !== null) this.ports.timers.clearTimer(this.retry);
    this.retry = null;
  }

  private tryAgainLater(): void {
    if (this.retry !== null) return;
    this.retry = this.ports.timers.setTimer(() => {
      this.retry = null;
      this.tries += 1;
      this.ports.refs.forgetRefused();
      this.ports.again();
    }, Math.min(REFUSED_AGAIN_MS * 2 ** this.tries, REFUSED_AGAIN_MAX_MS));
  }

  /** One after the other, always the one heard soonest of those without a reference. */
  private async follow(): Promise<void> {
    if (this.following) return;
    this.following = true;
    let toldAt = this.ports.timers.now();
    let untold = false;
    while (this.ports.attached()) {
      const key = this.keys().find((each) => !this.ports.refs.settled(each));
      if (key === undefined) break;
      await this.ensure(key);
      this.order();
      untold = true;
      if (this.ports.timers.now() - toldAt < TOLD_AGAIN_MS) continue;
      this.ports.again();
      toldAt = this.ports.timers.now();
      untold = false;
    }
    this.following = false;
    if (untold) this.ports.again();
  }
}
