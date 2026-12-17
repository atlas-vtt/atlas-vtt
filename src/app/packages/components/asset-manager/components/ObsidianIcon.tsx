import React, { useEffect, useRef } from 'react';
import { setIcon } from 'obsidian';

/** An icon by its Obsidian (Lucide) id, for icons named at run time, such as another plugin's. */
export function ObsidianIcon({ icon, className }: { icon: string; className?: string }): React.JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.replaceChildren();
    setIcon(el, icon);
  }, [icon]);
  return <span ref={ref} className={className} aria-hidden="true" />;
}
