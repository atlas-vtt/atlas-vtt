import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { Button } from '../common/primitives';
import { placeOf, type AnchorPlace } from './AreaLayer';

/** The box's button, which takes the focus as the box is drawn or let go, so Enter shows it. */
export function ShowButton({ busy, onShow }: { busy: boolean; onShow: () => void }): React.JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ place: AnchorPlace; shift: number }>({ place: 'below', shift: 0 });
  useEffect(() => {
    if (!busy) button.current?.focus({ preventScroll: true });
  }, [busy]);
  // Measured before it is painted, each time it is drawn: the box is let go in a new place, or the page is resized.
  useLayoutEffect(() => {
    const own = button.current;
    const box = own?.parentElement;
    const page = own?.closest('.asi-reader-page') ?? own?.closest('.asi-show-layer');
    if (!own || !box || !page) return;
    const next = placeOf(own.getBoundingClientRect(), box.getBoundingClientRect(), page.getBoundingClientRect());
    setAt((now) => (now.place === next.place && Math.abs(now.shift - next.shift) < 0.5 ? now : next));
  });
  return (
    <Button
      ref={button}
      type="button"
      variant="secondary"
      size="sm"
      className="asi-show-area__show"
      data-place={at.place}
      style={{ '--asi-show-shift': `${at.shift}px` } as React.CSSProperties}
      aria-busy={busy || undefined}
      disabled={busy}
      // A press here shows the box: it starts no box and moves none.
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onShow}
    >
      {t('reader.show.confirm')}
    </Button>
  );
}
