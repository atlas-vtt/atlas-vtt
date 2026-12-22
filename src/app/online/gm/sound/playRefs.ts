import { desiredSound } from '../../../sound/engine/desiredSound';
import { tracksFrom } from '../../../sound/engine/soundTimeline';
import type { TableSound } from '../../../sound/soundTypes';
import { ASSET_USES } from '../assets/assetUses.ts';
import type { Timers } from '../companionTimers.ts';
import type { SoundRefs } from './soundRefs.ts';
import { keysOfState } from './soundWire.ts';

/** How many sounds in the order they are heard must have a reference before players are told what plays: what sounds and the tracks after it, minutes of music. */
const NEAR_SOUNDS = 4;
/** How long a sound near at hand that could not be handed over (its copy not read, no salt yet) waits to be tried again. */
export const REFUSED_AGAIN_MS = 15_000;

export interface PlayRefsPorts {
  readonly refs: SoundRefs;
  readonly timers: Timers;
  table(): TableSound;
  now(): number;
  /** Whether players are told of the table's sound now. */
  attached(): boolean;
  /** The state may be told, or told anew: more of it has a reference. */
  again(): void;
  /** What plays, by id in the order it is heard, the first `sounding` already: it goes up in that order. */
  playOrder(ids: readonly string[], sounding: number): void;
}

/** A state's keys in the order players hear them from now on, and how many of them, from the first, sound now. What is leaving comes last. */
export function heardFrom(table: TableSound, tableMs: number): { readonly keys: string[]; readonly sounding: number } {
  const now = [...new Set(desiredSound(table, tableMs).voices.filter((voice) => voice.role !== 'out').map((voice) => voice.span.sound.key))];
  const coming = table.music ? tracksFrom(table.music, tableMs).map((track) => track.key) : [];
  return { keys: [...new Set([...now, ...coming, ...keysOfState(table)])], sounding: now.length };
}

/**
 * The references of what plays. Players are told a state as soon as what they hear next has one; a long list's
 * later tracks are then only named, which reads nothing of a long file, and get theirs one after the other
 * behind it, so a list of hundreds starts as soon as one of a single track.
 */
export class PlayRefs {
  private following = false;
  private retry: number | null = null;

  constructor(private readonly ports: PlayRefsPorts) {}

  /** Whether the state can be told now; where not, what it lacks is on its way and `again` follows. */
  ready(): boolean {
    const { refs } = this.ports;
    const { keys } = heardFrom(this.ports.table(), this.ports.now());
    const near = keys.slice(0, NEAR_SOUNDS).filter((key) => !refs.settled(key));
    const unnamed = keys.slice(NEAR_SOUNDS).filter((key) => !refs.named(key));
    if (near.length + unnamed.length === 0) return true;
    void Promise.all([...near.map((key) => refs.ensure(key, ASSET_USES.audio, true)), ...unnamed.map((key) => refs.name(key))]).then(() => {
      // Before the store answers their offer: else what was offered last would go up first.
      this.order();
      this.ports.again();
    });
    return false;
  }

  /** The state was told: its sounds go up in the order they are heard, and the later ones get their references. */
  told(): void {
    const keys = this.order();
    if (keys.slice(0, NEAR_SOUNDS).some((key) => this.ports.refs.known(key) === null)) this.tryAgainLater();
    void this.follow();
  }

  stop(): void {
    if (this.retry !== null) this.ports.timers.clearTimer(this.retry);
    this.retry = null;
  }

  private order(): string[] {
    const { keys, sounding } = heardFrom(this.ports.table(), this.ports.now());
    this.ports.playOrder(keys.flatMap((key) => this.ports.refs.known(key)?.id ?? []), sounding);
    return keys;
  }

  private tryAgainLater(): void {
    this.retry ??= this.ports.timers.setTimer(() => {
      this.retry = null;
      this.ports.refs.forgetRefused();
      this.ports.again();
    }, REFUSED_AGAIN_MS);
  }

  /** One after the other, always the one heard soonest of those without a reference. */
  private async follow(): Promise<void> {
    if (this.following) return;
    this.following = true;
    let found = false;
    while (this.ports.attached()) {
      const next = heardFrom(this.ports.table(), this.ports.now()).keys.find((key) => !this.ports.refs.settled(key));
      if (next === undefined) break;
      found = true;
      await this.ports.refs.ensure(next, ASSET_USES.audio, true);
    }
    this.following = false;
    if (found) this.ports.again();
  }
}
