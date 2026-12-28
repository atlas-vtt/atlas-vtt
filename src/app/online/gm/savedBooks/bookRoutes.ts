import type { Http } from '../../../account/http.ts';
import type { SaveBookRequest } from '../../protocol/index.ts';

/**
 * What became of a request about players' saved books: the server took it, it is to be tried again later
 * (not reached, busy, signed out), or this server never takes it: one from before saved books (404, 405), or
 * a table or player it does not know for this account.
 */
export type BookAnswer = 'taken' | 'later' | 'never';

/** The GM's account as these requests need it. */
export interface BookAccount {
  /** The account's token, or null while signed out. */
  token(): string | null;
  /** The server refused the token. */
  signedOutByServer(): void;
}

function answerOf(status: number): BookAnswer {
  if (status >= 200 && status < 300) return 'taken';
  return status === 404 || status === 405 ? 'never' : 'later';
}

/** The table server's routes for players' saved books, with the account's token in the `Authorization` header as `/api/tables` has it. */
export class BookRoutes {
  constructor(private readonly http: Http, private readonly origin: string, private readonly account: BookAccount) {}

  /** Saves a player's book at the table of `code`. */
  save(code: string, player: string, { book }: SaveBookRequest): Promise<BookAnswer> {
    return this.call('PUT', `/api/tables/${code}/books/${player}`, { book });
  }

  /** Deletes a player's saved book at the table of `code`, or every book saved there. */
  remove(code: string, player?: string): Promise<BookAnswer> {
    return this.call('DELETE', `/api/tables/${code}/books${player === undefined ? '' : `/${player}`}`);
  }

  private async call(method: 'PUT' | 'DELETE', path: string, json?: Readonly<Record<string, unknown>>): Promise<BookAnswer> {
    const token = this.account.token();
    if (token === null) return 'later';
    try {
      const { status } = await this.http({ url: `${this.origin}${path}`, method, authorization: `Bearer ${token}`, ...(json !== undefined && { json }) });
      if (status === 401) this.account.signedOutByServer();
      return answerOf(status);
    } catch {
      return 'later';
    }
  }
}
