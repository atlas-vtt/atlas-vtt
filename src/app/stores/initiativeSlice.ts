/**
 * Initiative Tracker State Slice
 * Provides initiative actions that can be spread into the main store
 */

import type { TokenEntity } from '../types';
import type { InitiativeState, InitiativeEntry } from '../types/initiativeTypes';
import type { SideId } from '../types/initiativeRulesTypes';
import { createDefaultInitiativeState } from '../types/initiativeTypes';
import { DEFAULT_INITIATIVE_RULES } from '../gameSystems/initiativeRules';
import { combatantModifier, ownModifier } from '../initiative/initiativeModifier';
import { rollInitiativeDice } from '../initiative/initiativeDice';
import { renumber } from '../initiative/turnOrder';
import { sortCombatants } from '../initiative/sortCombatants';
import { clearSittingOut } from '../initiative/rounds';
import { createInitiativeTurnActions, type InitiativeTurnActions } from './initiativeTurnActions';
import type { FightBinding } from './initiativeFightStart';
import { applyInitiativeRoll, hasInitiative, setInitiative, type InitiativeRoll } from '../initiative/awaitingInitiative';
import { newId } from '../utils/ids';

/**
 * Initiative slice state interface
 * These fields are added to ViewAtlasState
 */
export interface InitiativeSlice extends InitiativeTurnActions {
  // State
  initiative: InitiativeState;
  initiativeTrackerOpen: boolean;

  // Actions
  setInitiativeTrackerOpen: (open: boolean) => void;
  addToInitiative: (entry: Omit<InitiativeEntry, 'id' | 'order' | 'isActive'>) => string;
  updateInitiativeEntry: (id: string, updates: Partial<InitiativeEntry>) => void;
  /**
   * Rolls `roll` (the collection's initiative dice; a d20 when left out) for every combatant, adding
   * each one's modifier (`combatantModifier`: its own, else its statblock's from `fromStatblocks`).
   * A statblock's modifier is never written into the entry's `initiativeModifier`; what a roll
   * added is kept as `rolledModifier`, which only breaks ties between equal totals.
   */
  rollAllInitiative: (roll?: string, fromStatblocks?: ReadonlyMap<string, number>) => void;
  rollEntryInitiative: (id: string, roll?: string, fromStatblock?: number | null) => void;
  /** Asks the players of these combatants, by entry id, for their initiative. One that has a number, or its dice in the air, is not asked. */
  askForInitiative: (ids: readonly string[]) => void;
  /** Ends every ask, also those whose dice are in the air: they give no number any more. */
  endInitiativeAsks: () => void;
  /**
   * A player's dice for the initiative of combatant `id` are in the air. Answers the ask they stand for;
   * null where it has a number or other dice of it fly.
   */
  throwPlayersInitiative: (id: string) => string | null;
  /**
   * The dice thrown for the ask `askId` landed: `roll` becomes its combatant's number while that very ask
   * stands. Without a roll the ask only ends.
   */
  landPlayersInitiative: (askId: string, roll: InitiativeRoll | null) => void;
  reorderInitiative: (fromIndex: number, toIndex: number) => void;
  moveToFront: (id: string) => void;
  moveToBack: (id: string) => void;
  /** The order the sides of this scene's fights by sides act in, as the GM dragged them (`InitiativeState.sideOrder`). */
  setSideOrder: (order: SideId[]) => void;
  /** Removes every combatant and ends the fight. */
  resetInitiative: () => void;
}

/**
 * Store state type that the initiative actions need access to
 */
interface InitiativeStoreState {
  initiative: InitiativeState;
  initiativeTrackerOpen: boolean;
  objects: {
    tokens: Record<string, TokenEntity>;
  };
  mapPath?: string | null | undefined;
}

/**
 * Immer set function type
 */
type ImmerSet = (fn: (draft: InitiativeStoreState) => void) => void;

export function createInitialInitiativeState(): Pick<InitiativeSlice, 'initiative' | 'initiativeTrackerOpen'> {
  return {
    initiative: createDefaultInitiativeState(),
    initiativeTrackerOpen: false,
  };
}

/** What a combatant rolls where the caller names no dice. */
const DEFAULT_ROLL = DEFAULT_INITIATIVE_RULES.roll;

/**
 * Creates the initiative actions for the store
 * These are spread into the main store's immer state creator
 * @param set - The immer set function from the store
 */
export function createInitiativeActions(
  set: ImmerSet,
  get: () => InitiativeStoreState,
  binding: FightBinding,
): Omit<InitiativeSlice, 'initiative' | 'initiativeTrackerOpen'> {
  const { random } = binding;
  return {
    ...createInitiativeTurnActions(set, get, binding),

    setInitiativeTrackerOpen: (open) => set((draft) => {
      draft.initiativeTrackerOpen = open;
    }),

    addToInitiative: (entry) => {
      const id = newId('init');
      set((draft) => {
        const order = draft.initiative.entries.length;
        const newEntry: InitiativeEntry = {
          ...entry,
          id,
          order,
          // The first combatant carries the turn; by sides the turn is a side's
          isActive: draft.initiative.entries.length === 0 && !draft.initiative.sides,
        };
        draft.initiative.entries.push(newEntry);
      });
      return id;
    },

    updateInitiativeEntry: (id, updates) => set((draft) => {
      const entry = draft.initiative.entries.find(e => e.id === id);
      if (entry) {
        const initiativeChanged = updates.initiative !== undefined && updates.initiative !== entry.initiative;
        const modifierChanged = updates.initiativeModifier !== undefined && updates.initiativeModifier !== entry.initiativeModifier;
        const { initiative, ...rest } = updates;
        Object.assign(entry, rest);
        if (initiative !== undefined) setInitiative(entry, initiative);
        // A number or modifier of its own replaces where Act Now placed it
        if (initiativeChanged || modifierChanged) delete entry.tieBreak;

        // The order always follows the numbers
        if (initiativeChanged) sortCombatants(draft.initiative);
      }
    }),

    rollAllInitiative: (roll = DEFAULT_ROLL, fromStatblocks) => {
      const rolls = new Map(get().initiative.entries
        // Players at the table roll themselves; the GM types their number in
        .filter(entry => entry.partyMemberId === undefined)
        .map((entry): [string, InitiativeRoll] => {
          const modifier = combatantModifier(ownModifier(entry), fromStatblocks?.get(entry.id));
          return [entry.id, { total: rollInitiativeDice(roll, random) + modifier, modifier }];
        }));
      set((draft) => {
        for (const entry of draft.initiative.entries) {
          const rolled = rolls.get(entry.id);
          if (rolled) applyInitiativeRoll(entry, rolled);
        }
        sortCombatants(draft.initiative);
      });
    },

    rollEntryInitiative: (id, roll = DEFAULT_ROLL, fromStatblock) => {
      const entry = get().initiative.entries.find(e => e.id === id);
      if (!entry) return;
      const modifier = combatantModifier(ownModifier(entry), fromStatblock);
      const rolled = { total: rollInitiativeDice(roll, random) + modifier, modifier };
      set((draft) => {
        const current = draft.initiative.entries.find(e => e.id === id);
        if (current) applyInitiativeRoll(current, rolled);
        sortCombatants(draft.initiative);
      });
    },

    askForInitiative: (ids) => set((draft) => {
      for (const entry of draft.initiative.entries) {
        if (ids.includes(entry.id) && !hasInitiative(entry) && !entry.asked?.thrown) entry.asked = { id: newId('ask') };
      }
    }),

    endInitiativeAsks: () => set((draft) => {
      for (const entry of draft.initiative.entries) delete entry.asked;
    }),

    throwPlayersInitiative: (id) => {
      const entry = get().initiative.entries.find((candidate) => candidate.id === id);
      if (!entry || hasInitiative(entry) || entry.asked?.thrown) return null;
      const asked = { id: newId('ask'), ...entry.asked, thrown: true as const };
      set((draft) => {
        const thrown = draft.initiative.entries.find((candidate) => candidate.id === id);
        if (thrown) thrown.asked = asked;
      });
      return asked.id;
    },

    landPlayersInitiative: (askId, roll) => set((draft) => {
      const entry = draft.initiative.entries.find(({ asked }) => asked?.id === askId);
      if (!entry) return;
      if (roll === null) {
        delete entry.asked;
        return;
      }
      applyInitiativeRoll(entry, roll);
      sortCombatants(draft.initiative);
    }),

    reorderInitiative: (fromIndex, toIndex) => set((draft) => {
      const { entries } = draft.initiative;
      if (fromIndex < 0 || fromIndex >= entries.length) return;
      if (toIndex < 0 || toIndex >= entries.length) return;

      const [movedEntry] = entries.splice(fromIndex, 1);
      if (!movedEntry) return;

      entries.splice(toIndex, 0, movedEntry);
      renumber(entries);
    }),

    moveToFront: (id) => set((draft) => {
      const index = draft.initiative.entries.findIndex(e => e.id === id);
      if (index <= 0) return;

      const [entry] = draft.initiative.entries.splice(index, 1);
      if (!entry) return;

      draft.initiative.entries.unshift(entry);
      renumber(draft.initiative.entries);
    }),

    moveToBack: (id) => set((draft) => {
      const { entries } = draft.initiative;
      const index = entries.findIndex(e => e.id === id);
      if (index < 0 || index >= entries.length - 1) return;

      const [entry] = entries.splice(index, 1);
      if (!entry) return;

      entries.push(entry);
      renumber(entries);
    }),

    setSideOrder: (order) => set((draft) => {
      draft.initiative.sideOrder = order;
    }),

    resetInitiative: () => set((draft) => {
      draft.initiative.entries = [];
      draft.initiative.isActive = false;
      draft.initiative.round = 0;
      delete draft.initiative.sides;
      delete draft.initiative.cards;
      clearSittingOut(draft.initiative);
    }),
  };
}
