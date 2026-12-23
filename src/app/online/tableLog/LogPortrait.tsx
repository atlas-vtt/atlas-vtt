import type { ReactElement } from 'react';
import { TokenPortrait } from '../../packages/components/shared/TokenPortrait';
import { useTokenLook } from '../../tokenLooks/useTokenLook';
import type { Portrait } from './panelTypes.ts';

/**
 * A portrait of the log: the ring a table's log carries, Atlas's own or none in its colour, worn as the viewer's
 * looks draw a token without a look of its own. A log carries no more of a token.
 */
export function LogPortrait({ portrait, className, close = false }: { readonly portrait: Portrait; readonly className: string; readonly close?: boolean }): ReactElement {
  const look = useTokenLook({ imagePath: '', showRing: portrait.showRing, ringColor: portrait.ringColor });
  return <TokenPortrait className={className} src={portrait.src} alt="" look={look} fit={close ? 'close' : undefined} />;
}
