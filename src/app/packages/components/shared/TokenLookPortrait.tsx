import React from 'react';
import type { LookSubject } from '../../../tokenLooks/lookSource';
import { useTokenLook } from '../../../tokenLooks/useTokenLook';
import { TokenPortrait, type TokenPortraitProps } from './TokenPortrait';

/** A `TokenPortrait` of `token` wearing the look it shows now (`useTokenLook`), and the next one when it changes. */
export function TokenLookPortrait({ token, ...props }: Omit<TokenPortraitProps, 'look'> & { token: LookSubject }): React.JSX.Element {
  return <TokenPortrait {...props} look={useTokenLook(token)} />;
}
