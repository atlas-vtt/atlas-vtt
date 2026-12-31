import type { MadeToken, NewToken, TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { LibraryStandIn } from '../scanJob/scanFixtures';

/** An Atlas with a token creator, and the user in it. */

export type Asked = readonly Omit<NewToken, 'collectionId'>[];
/** What the user does in Atlas's token creator: the names they give, by the ones handed over; a name left out is not made. */
export type User = (asked: Asked) => { readonly collectionId?: string; readonly names: Readonly<Record<string, string>> };

export const KEEPS: User = (asked) => ({ names: Object.fromEntries(asked.map(({ name }) => [name, name])) });
export const CLOSES: User = () => ({ names: {} });

/** `library`, with a token creator in which `user.does` what it does. */
export function withCreator(library: LibraryStandIn, user: { does: User }, opened: { asked: Asked; collectionId: string }[]): TokenLibrary {
  return {
    ...library,
    makeWithUser: async (asked, collectionId) => {
      opened.push({ asked, collectionId });
      const done = user.does(asked);
      const into = done.collectionId ?? collectionId;
      return Promise.all(asked.map(async (token): Promise<MadeToken | null> => {
        const name = done.names[token.name];
        return name === undefined ? null : { ...await library.create({ ...token, name, collectionId: into }), collectionId: into };
      }));
    },
  };
}
