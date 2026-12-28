import React, { useRef } from 'react';
import { t } from '../../i18n';

/** The tab every such note has: the note itself. */
export const NOTES_TAB = 'notes';

export interface NoteTabBarProps {
  readonly tabs: readonly { readonly id: string; readonly label: string }[];
  readonly active: string;
  readonly onSelect: (id: string) => void;
}

const STEPS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowLeft: -1 };

/** "Notes" and the tabs beside it; the arrow keys move along them. */
export function NoteTabBar({ tabs, active, onSelect }: NoteTabBarProps): React.JSX.Element {
  const bar = useRef<HTMLDivElement>(null);
  const all = [{ id: NOTES_TAB, label: t('noteTabs.notes') }, ...tabs];

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const step = STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = all[(all.findIndex(({ id }) => id === active) + step + all.length) % all.length];
    if (next === undefined) return;
    onSelect(next.id);
    bar.current?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
  };

  return (
    <div ref={bar} className="atlas-note-tabs__bar" role="tablist" onKeyDown={onKeyDown}>
      {all.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="tab"
          data-tab={id}
          aria-selected={id === active}
          tabIndex={id === active ? 0 : -1}
          className={`atlas-note-tabs__tab${id === active ? ' atlas-active' : ''}`}
          onClick={() => onSelect(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
