import type { PreviewImage } from './types';
import { keepHeld } from '../../../../ringPanel/heldPictures';
import { picturesOfLooks } from '../../../../tokenLooks/lookPictures';

/** Cards another plugin asked Create tokens to open with (`tokenEditor.create`), in a collection. */
export interface CreatorRequest {
  readonly images: readonly PreviewImage[];
  readonly collectionId: string;
  /** Called by the creator that took the cards. */
  readonly taken: () => void;
}

let waiting: readonly CreatorRequest[] = [];
const listeners = new Set<() => void>();
// The pictures a plugin put on the cards it asked for are the request's until a creator takes it or it is withdrawn.
keepHeld(() => picturesOfLooks(waiting.flatMap((request) => request.images)));

function changed(next: readonly CreatorRequest[]): void {
  waiting = next;
  for (const listener of [...listeners]) listener();
}

/**
 * The requests no Create tokens has taken yet: an open asset manager opens Create tokens for them, and the first
 * creator that is open for new tokens takes them all.
 */
export const creatorRequests = {
  list: (): readonly CreatorRequest[] => waiting,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  add: (request: CreatorRequest): void => changed([...waiting, request]),
  /** Takes `request` out; false where it was taken or withdrawn already. */
  remove: (request: CreatorRequest): boolean => {
    if (!waiting.includes(request)) return false;
    changed(waiting.filter((each) => each !== request));
    return true;
  },
};
