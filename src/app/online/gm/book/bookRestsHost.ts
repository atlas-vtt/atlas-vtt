import { t } from '../../../i18n';
import type { BookRestsHost } from './bookRests.ts';
import type { BookSharePorts } from './bookSharePorts.ts';
import type { Characters } from './characters.ts';

/** What the books know that rests at a running table ask for. */
export interface RestingBooks {
  characters(): Pick<Characters, 'of' | 'all' | 'playedBy'>;
  isOnline(player: string): boolean;
  /** Whether a player is connected and within their rate of writes into their book. */
  mayWrite(player: string): boolean;
  /** The player is sent their statblock again, while the table runs. */
  resend(player: string): void;
}

/** The table and its books as `BookRests` asks for them. */
export function bookRestsHost(ports: BookSharePorts, books: RestingBooks): BookRestsHost {
  return {
    rests: ports.rests,
    cards: ports.cards,
    randomId: () => ports.randomId(),
    answer: (player, request, outcome) => ports.send({ t: 'book-rest-answer', request, outcome }, player),
    character: (player) => books.characters().of(player),
    played: () => books.characters().all(),
    playedBy: () => books.characters().playedBy(),
    isOnline: (player) => books.isOnline(player),
    call: (player, call) => ports.send(call, player),
    untaken: (names, rest) => ports.notice(t('online.rest.untaken', { names: names.join(', '), rest })),
    mayWrite: (player) => books.mayWrite(player),
    resend: (player) => books.resend(player),
    changed: () => ports.cardsChanged(),
  };
}
