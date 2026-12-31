import React from 'react';
import { TokenLookPortrait } from '../../../packages/components/shared/TokenLookPortrait';
import type { LookSubject } from '../../../tokenLooks/lookSource';

/** A statblock's art as its token stands on the table: the ring as wide as the art's box, what comes over it reaching past. */
export function StatblockTokenArt({ src, alt, token }: { src: string; alt: string; token: LookSubject }): React.JSX.Element {
  return <TokenLookPortrait className="atlas-sb-token-image" src={src} alt={alt} token={token} fit="card" depth />;
}
