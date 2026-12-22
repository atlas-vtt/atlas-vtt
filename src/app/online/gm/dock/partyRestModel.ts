import type { PartyRest, PartyRestOption, PartyRestView } from '../book/PartyRest.ts';
import { runInBackground } from '../../../utils/backgroundTask';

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
