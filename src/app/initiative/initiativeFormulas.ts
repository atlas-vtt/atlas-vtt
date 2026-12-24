import type { TokenEntity } from '../types';
import type { InitiativeRules } from '../types/initiativeRulesTypes';
import type { InitiativeEntry } from '../types/initiativeTypes';
import { combatantModifier, ownModifier, statblockInitiativeModifier } from './initiativeModifier';
import type { ModifierStatblock } from './modifierFields';
import { linkedNote } from './statblockModifiers';

/** The roll with its modifier: `1d20+3`, `1d20-1`, the bare dice for none. */
const withModifier = (roll: string, modifier: number): string => (modifier === 0 ? roll : `${roll}${modifier > 0 ? '+' : ''}${modifier}`);

/** A statblock note as last read: undefined before its first read ended, null where it held none. */
interface ReadNote {
  statblock: ModifierStatblock | null | undefined;
  /** Whether that is what the note holds, as far as is known, or a read of it runs. */
  fresh: boolean;
}

/**
 * What combatants roll for initiative by the rules of the moment: the dice with their modifier, as the
 * GM's own roll for them adds it. It is worked out at each call, so other rules and another modifier
 * count at once; only the statblocks are kept as last read, since a note is read in the background.
 */
export class InitiativeFormulas {
  private readonly notes = new Map<string, ReadNote>();

  /** `changed` is called once a statblock was read: formulas that waited for it can be given, and others may be others. */
  constructor(private readonly read: (path: string) => Promise<ModifierStatblock | null>, private readonly changed: () => void) {}

  /** The formula of `entry` by `rules`; null while its statblock is read for the first time. */
  of(entry: InitiativeEntry, tokens: Readonly<Record<string, TokenEntity>>, rules: InitiativeRules): string | null {
    const own = ownModifier(entry);
    const path = own === undefined ? linkedNote(tokens, entry) : undefined;
    const statblock = path === undefined ? null : this.statblock(path);
    if (statblock === undefined) return null;
    return withModifier(rules.roll, combatantModifier(own, statblock && statblockInitiativeModifier(statblock, rules)));
  }

  /** The note at `path`, or every note with null, may read otherwise: it is read again when it is next asked for, and counts as last read until then. */
  refresh(path: string | null): void {
    for (const [at, note] of this.notes) if (path === null || at === path) note.fresh = false;
  }

  private statblock(path: string): ModifierStatblock | null | undefined {
    const note = this.notes.get(path) ?? { statblock: undefined, fresh: false };
    if (!note.fresh) {
      note.fresh = true;
      this.notes.set(path, note);
      void this.read(path).catch(() => null).then((statblock) => this.take(note, statblock));
    }
    return note.statblock;
  }

  private take(note: ReadNote, statblock: ModifierStatblock | null): void {
    const before = note.statblock;
    note.statblock = statblock;
    // A note that cannot be read yet (its plugin still reads the vault) is asked for again the next time
    if (statblock === null) note.fresh = false;
    if (statblock !== null || before !== null) this.changed();
  }
}
