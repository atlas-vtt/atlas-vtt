import type { PartyRest, PartyRestOption, PartyRestView } from '../book/PartyRest.ts';
import { runInBackground } from '../../../utils/backgroundTask';

/** What the GM does with a player's rest request: nothing while its card has not stood long enough to be meant. */
export interface RestActions {
  approve(key: string): void;
  /** Approves every request for the rest `button` in one press. */
  approveAll(button: string): void;
  decline(key: string): void;
}

/** The rests the GM may call for the party, and the one called now. */
export interface PartyRestFacts {
  readonly options: readonly PartyRestOption[];
  readonly call: PartyRestView | null;
}

/** A rest for the whole party, or some of it. */
export interface PartyRestActions {
  startRest(name: string, characters: readonly string[]): void;
  finishRest(): void;
  endRest(): void;
}

export type PartyRestApi = PartyRestActions & { facts(): PartyRestFacts };

/** The running table's rests for the party (`party` null while none runs), as the panel reads and calls them. */
export function partyRestApi(party: () => Pick<PartyRest, 'options' | 'view' | 'start' | 'finish' | 'end'> | null): PartyRestApi {
  const taking = (rest: Promise<void> | undefined): void => runInBackground(rest ?? Promise.resolve(), 'Taking the party\'s rest');
  return {
    facts: () => ({ options: party()?.options() ?? [], call: party()?.view() ?? null }),
    startRest: (name, characters) => taking(party()?.start(name, characters)),
    finishRest: () => taking(party()?.finish()),
    endRest: () => party()?.end(),
  };
}

/** The GM's answers to the rest requests of the running table (`requests` null while none runs). */
export function restActions(requests: () => RestActions | null): RestActions {
  return {
    approve: (key) => requests()?.approve(key),
    approveAll: (button) => requests()?.approveAll(button),
    decline: (key) => requests()?.decline(key),
  };
}
