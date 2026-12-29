import { parseCollectedWaiting, type CollectedWaiting, type CollectWaitingRequest, type SettleWaitingRequest } from '../../protocol/index.ts';
import { answerOf, type BookAnswer, type BookRoutes } from './bookRoutes.ts';

/** What players changed while no table was open, as the table server hands it over; else as a saved book's answer (`BookAnswer`), where `never` is a server from before it. */
export type CollectAnswer = CollectedWaiting | Exclude<BookAnswer, 'taken'>;

/** The table server's routes for what players changed in their saved books while no table was open (`waitingRequests.ts`), with the account a saved book is sent with. */
export class WaitingRoutes {
  constructor(private readonly routes: BookRoutes, private readonly code: string) {}

  /** Hands over to the running table `request` names what waits for its players. */
  async collect(request: CollectWaitingRequest): Promise<CollectAnswer> {
    const answer = await this.routes.call('POST', `/api/tables/${this.code}/waiting/collect`, { ...request });
    if (answer === null) return 'later';
    const got = answerOf(answer);
    return got === 'taken' ? parseCollectedWaiting(answer.json) ?? 'later' : got;
  }

  /** Tells the server what became of writes it handed over. */
  async settle(request: SettleWaitingRequest): Promise<BookAnswer> {
    const answer = await this.routes.call('POST', `/api/tables/${this.code}/waiting/settle`, { ...request });
    return answer === null ? 'later' : answerOf(answer);
  }
}
