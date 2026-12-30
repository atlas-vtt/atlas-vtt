import { field, type Http, type HttpResponse } from '../../../account/http.ts';
import type { DeleteCharacterRequest, SaveBookRequest } from '../../protocol/index.ts';

/**
 * What became of a saved book sent: the server took it, it is to be tried again later (not reached, busy,
 * signed out, a player its roster does not name yet), or this table's books are never taken: a server from
 * before saved books (404, 405), or one that takes no more of this table's (409: the table is over there,
 * its books were deleted, or its code is another account's).
 */
export type BookAnswer = 'taken' | 'later' | 'never';

/** The GM's account as these requests need it. */
export interface BookAccount {
  /** The account's token, or null while signed out. */
  token(): string | null;
  /** The server refused the token. */
  signedOutByServer(): void;
}

const isTaken = (status: number): boolean => status >= 200 && status < 300;

export function answerOf({ status, json }: HttpResponse): BookAnswer {
  if (isTaken(status)) return 'taken';
  return status === 409 || status === 405 || (status === 404 && field(json, 'error') !== 'unknown-player') ? 'never' : 'later';
}

/** The table server's routes for players' saved books, with the account's token in the `Authorization` header as `/api/tables` has it. */
export class BookRoutes {
  constructor(private readonly http: Http, private readonly origin: string, private readonly account: BookAccount) {}

  /** Saves a player's book at the table of `code`, for the running table the request names. */
  async save(code: string, player: string, request: SaveBookRequest): Promise<BookAnswer> {
    const answer = await this.call('PUT', `/api/tables/${code}/books/${player}`, { ...request });
    return answer === null ? 'later' : answerOf(answer);
  }

  /**
   * Deletes a player's saved book at the table of `code`, or every book saved there; true where nothing is
   * left to ask: the server did it (also where nothing was), or keeps no books (404, 405). The server says
   * whose a code is: one of another account's (409) waits for that account.
   */
  async remove(code: string, player?: string, characterTag?: string): Promise<boolean> {
    const path = `/api/tables/${code}/books${player === undefined ? '' : `/${player}`}`;
    const answer = characterTag === undefined ? await this.call('DELETE', path)
      : await this.call('POST', `${path}/character`, { characterTag } satisfies DeleteCharacterRequest);
    return answer !== null && (isTaken(answer.status) || answer.status === 404 || answer.status === 405);
  }

  /** The server's answer; null where it was not asked (signed out) or not reached. */
  async call(method: 'PUT' | 'POST' | 'DELETE', path: string, json?: Readonly<Record<string, unknown>>): Promise<HttpResponse | null> {
    const token = this.account.token();
    if (token === null) return null;
    try {
      const answer = await this.http({ url: `${this.origin}${path}`, method, authorization: `Bearer ${token}`, ...(json !== undefined && { json }) });
      if (answer.status === 401) this.account.signedOutByServer();
      return answer;
    } catch {
      return null;
    }
  }
}
