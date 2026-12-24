import type { ApiVersion } from './apiTypes';

/**
 * The version of `AtlasApi`. Major 0 while companions are built against one exact minor: a change to what is there
 * raises the minor, a part that comes in addition does not, and companions look for it (`api.rings`). Major 1 freezes
 * it; from then on only additions, which raise the minor.
 */
export const API_VERSION: ApiVersion = Object.freeze({ major: 0, minor: 3 });
