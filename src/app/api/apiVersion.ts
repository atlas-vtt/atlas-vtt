import type { ApiVersion } from './apiTypes';

/**
 * The version of `AtlasApi` as companions of major 0 read it. It stays 0.3: the published Atlas Books 0.1.2 takes this
 * one exact version and refuses every other, so raising it would switch off a Books nobody has updated yet. What the API
 * offers now is `CURRENT_API`.
 */
export const API_VERSION: ApiVersion = Object.freeze({ major: 0, minor: 3 });

/**
 * What `AtlasApi` offers now. The API only adds: every addition raises the minor, and a companion names the oldest one
 * it works with (`CompanionSignIn.needsApi`), never an exact one. A break, if there ever is one, raises the major past 1,
 * and `API_VERSION`'s with it: Books 0.1.3 and 0.1.4 read that one alone.
 */
export const CURRENT_API: ApiVersion = Object.freeze({ major: 0, minor: 5 });
