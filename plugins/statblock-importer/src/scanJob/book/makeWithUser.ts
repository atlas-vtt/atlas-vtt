import type { TokenLibrary } from '../../atlas/atlasLibrary';
import type { LibraryToken } from './bookDraft';
import type { TokenArt } from './bookPlan';
import { ringedArt, type PlannedTokenWork, type TokenPicture } from './libraryTokens';
import { orderTokenWork, pagesToRender, TOKEN_PREFETCH } from './saveTokens';

/**
 * New tokens with a picture are not put into Atlas's library by an import: they are drawn and handed to Atlas's token
 * creator, where the user gives them ring, background, name and collection. Atlas has them once the user presses Create
 * there, and those the user took out or closed it on stay in the book alone.
 */

export type NewTokenWork = Extract<PlannedTokenWork, { readonly kind: 'create' }>;

/** Whether the user makes this token in Atlas's token creator. One of initials alone has nothing to lay in a ring. */
export const isMadeWithUser = (work: PlannedTokenWork): work is NewTokenWork => work.kind === 'create' && work.planned.art.kind !== 'initials';

export interface MakeWithUserInput {
  readonly tokens: TokenLibrary;
  readonly ask: NonNullable<TokenLibrary['makeWithUser']>;
  readonly work: readonly NewTokenWork[];
  readonly collectionId: string;
  readonly artPicture: (art: TokenArt) => Promise<TokenPicture>;
  readonly withPictureHelpers?: (<T>(pagesNeeded: number, use: () => Promise<T>) => Promise<T>) | undefined;
  readonly tag: string | null;
  readonly signal?: AbortSignal | undefined;
  readonly onFailed: (name: string, error: unknown) => void;
  readonly onStep: () => Promise<void>;
  /** Atlas's token creator is about to open. */
  readonly onOpen?: (() => void) | undefined;
  /** Resolves once the tokens the user is about to be asked for are written down. */
  readonly pending: (work: readonly NewTokenWork[]) => Promise<void>;
}

export interface MadeWithUser {
  readonly made: readonly LibraryToken[];
  /** The collection the user made them in; `null` where they made none. */
  readonly collectionId: string | null;
  /** How many the user was shown and did not make. */
  readonly left: number;
  /** The import was stopped while the creator was open. */
  readonly cutOff: boolean;
}

const NOTHING: MadeWithUser = { made: [], collectionId: null, left: 0, cutOff: false };

/** Resolves as `answer` does, or with `null` once `signal` is aborted: a book that closes does not wait for the user. */
function unlessStopped<T>(answer: Promise<T>, signal: AbortSignal | undefined): Promise<T | null> {
  if (!signal) return answer;
  return new Promise((resolve, reject) => {
    const stop = (): void => resolve(null);
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    answer.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

export async function makeWithUser(input: MakeWithUserInput): Promise<MadeWithUser> {
  const { tokens, collectionId, tag, signal } = input;
  const work = orderTokenWork(input.work) as NewTokenWork[];
  const pictures = new Map<NewTokenWork, TokenPicture>();
  const waiting = work.values();
  const drawNext = async (): Promise<void> => {
    for (const item of waiting) {
      if (signal?.aborted) return;
      try {
        pictures.set(item, await input.artPicture(ringedArt(tokens, item.planned.art)));
      } catch (error: unknown) {
        input.onFailed(item.planned.name, error);
      }
      await input.onStep();
    }
  };
  const draw = async (): Promise<void> => void (await Promise.all(Array.from({ length: Math.min(TOKEN_PREFETCH, work.length) }, drawNext)));
  const pages = pagesToRender(work);
  await (input.withPictureHelpers && pages > 0 ? input.withPictureHelpers(pages, draw) : draw());
  // In the book's order, not the order they were drawn in.
  const drawn = input.work.flatMap((item) => { const picture = pictures.get(item); return picture ? [{ item, picture }] : []; });
  if (signal?.aborted || drawn.length === 0) return NOTHING;
  await input.pending(drawn.map(({ item }) => item));
  input.onOpen?.();
  const answers = await unlessStopped(input.ask(drawn.map(({ item: { planned, key }, picture }) => ({
    name: planned.name, key, ...picture,
    ...(planned.statblockPath !== null ? { statblockPath: planned.statblockPath } : {}),
    ...(tag !== null ? { tags: [tag] } : {}),
  })), collectionId), signal);
  if (!answers) return { ...NOTHING, cutOff: true };
  const made = drawn.flatMap(({ item }, index): LibraryToken[] => {
    const token = answers[index];
    return token ? [{ of: item.planned.of, tokenId: token.id, imagePath: token.imagePath, made: item.targetMade, ...(tag !== null ? { tagged: true as const } : {}) }] : [];
  });
  return { made, collectionId: answers.find((token) => token !== null)?.collectionId ?? null, left: drawn.length - made.length, cutOff: false };
}
