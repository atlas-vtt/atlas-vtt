import React, { useLayoutEffect, useRef, useState } from 'react';
import { focusPages } from '../../read/pagesFocus';
import { playTurn } from './sideMotion';

interface SideStageProps {
  /** What is open, by its key; `null` while the list shows. */
  readonly open: string | null;
  readonly list: React.ReactNode;
  readonly one: React.ReactNode;
}

/** A token's picture as the list and what is open show it: ours, or the round art of Atlas's sheet. */
const PICTURE = '.asi-book-token-art, .atlas-sb-token-socket';

/**
 * A list and the one thing of it that is open, one in place of the other (`sideMotion`). The list stays as it is under
 * what is open, scrolled where it was, and what was open stays until it has gone.
 */
export function SideStage({ open, list, one }: SideStageProps): React.JSX.Element {
  const [kept, setKept] = useState(open);
  if (open !== null && open !== kept) setKept(open);
  const last = useRef(one);
  if (open !== null) last.current = one;
  const [listBox, oneBox] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const opens = open !== null;
  const was = useRef(opens);
  // Which it is of at the turn: opening another while one is open is no turn.
  const key = useRef(kept);
  key.current = open ?? key.current;
  useLayoutEffect(() => {
    if (was.current === opens) return undefined;
    was.current = opens;
    const [from, to] = [listBox.current, oneBox.current];
    if (!from || !to) return undefined;
    const small = (): HTMLElement | null => (key.current === null ? null : from.querySelector<HTMLElement>(`[data-item="${CSS.escape(key.current)}"] .asi-book-token-art`));
    // Who works by keys goes on where the turn leads.
    const focused = from.ownerDocument.activeElement;
    if (opens ? from.contains(focused) : to.contains(focused)) {
      const next = opens ? to.querySelector<HTMLElement>('button') : small()?.closest('[data-item]')?.querySelector<HTMLElement>('button');
      // Its row may be gone, with it or out of the list's view.
      if (next) next.focus({ preventScroll: true });
      else focusPages(from);
    }
    return playTurn({ list: from, one: to, opens, small, large: () => to.querySelector<HTMLElement>(PICTURE) }, () => {
      if (!opens) setKept(null);
    });
  }, [opens]);
  return (
    <div className="asi-side-stage">
      <div ref={listBox} className="asi-side-stage__side" data-away={opens || undefined} inert={opens}>{list}</div>
      {kept !== null && <div ref={oneBox} className="asi-side-stage__side" data-away={!opens || undefined} inert={!opens}>{last.current}</div>}
    </div>
  );
}
