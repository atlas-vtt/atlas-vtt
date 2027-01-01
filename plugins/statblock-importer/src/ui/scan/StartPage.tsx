import React, { useId } from 'react';
import type { LucideIcon } from 'lucide-react';

/** Extract's page before a book is open for its statblocks: one message in the tab's middle, and the way on (`children`). */
export function StartPage({ icon: Icon, title, lede, children }: { icon: LucideIcon; title: string; lede?: string; children?: React.ReactNode }): React.JSX.Element {
  const id = useId();
  return (
    <section className="asi-library-empty asi-find-start" aria-labelledby={id}>
      <Icon className="asi-library-empty__icon" aria-hidden="true" />
      <h2 className="asi-library-empty__title" id={id}>{title}</h2>
      {lede !== undefined && <p className="asi-library-empty__lede" role="status">{lede}</p>}
      {children}
    </section>
  );
}
