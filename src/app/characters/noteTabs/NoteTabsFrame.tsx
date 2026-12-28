import React, { useLayoutEffect, useRef, useState } from 'react';
import type { App } from 'obsidian';
import type { CharacterNoteTab } from './characterNoteTabs';
import { NOTES_TAB, NoteTabBar } from './NoteTabBar';

export interface NoteTabsFrameProps {
  readonly app: App;
  readonly notePath: string;
  readonly tabs: readonly CharacterNoteTab[];
  readonly active: string;
  readonly onSelect: (id: string) => void;
  /** The row of tabs is in the page: it wraps where it is narrow, and the note begins below it. */
  readonly onRow: (row: HTMLElement | null) => void;
}

/** The row of tabs, whose far end is the open tab's own to fill, and the open tab below it; nothing below it while the note shows. */
export function NoteTabsFrame({ app, notePath, tabs, active, onSelect, onRow }: NoteTabsFrameProps): React.JSX.Element {
  const [rowEnd, setRowEnd] = useState<HTMLElement | null>(null);
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    onRow(row.current);
    return () => onRow(null);
  }, [onRow]);
  const open = active === NOTES_TAB ? undefined : tabs.find(({ id }) => id === active);
  return (
    <>
      <div ref={row} className="atlas-note-tabs__row">
        <NoteTabBar tabs={tabs.map((tab) => ({ id: tab.id, label: tab.label() }))} active={active} onSelect={onSelect} />
        <div ref={setRowEnd} className="atlas-note-tabs__row-end" />
      </div>
      {open && (
        <div key={`${open.id}:${notePath}`} className="atlas-note-tabs__panel" role="tabpanel">
          <open.Panel app={app} notePath={notePath} rowEnd={rowEnd} />
        </div>
      )}
    </>
  );
}
