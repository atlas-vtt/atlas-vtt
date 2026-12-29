import type { TokenLook } from './lookTypes';

/** What a token made from now on starts with: depth. A token without a look, made before, stays flat until its GM turns it on. */
export const NEW_TOKEN_LOOK: Readonly<TokenLook> = Object.freeze({ depth: true });
