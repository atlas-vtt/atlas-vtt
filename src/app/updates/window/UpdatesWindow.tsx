import React, { useEffect, useState, useSyncExternalStore } from 'react';
import type { FetchedNotes } from '../notes/fetchedNotes';
import type { UpdatePart } from '../parts/updateParts';
import type { UpdatesStore } from '../updatesStore';
import { PartPage } from './PartPage';
import { UpdatesFooter } from './UpdatesFooter';
import { UpdatesSidebar } from './UpdatesSidebar';

/** What the window's buttons do; the window only draws. */
export interface UpdatesActions {
  readonly checkAgain: () => void;
  /** Install with Obsidian for `part`, with `waiting` parts waiting in all. */
  readonly install: (part: UpdatePart, waiting: number) => void;
  readonly updateAtlas: () => void;
  readonly setShowAfterUpdates: (shown: boolean) => void;
  readonly close: () => void;
}

interface Props {
  store: UpdatesStore;
  fetched: FetchedNotes;
  actions: UpdatesActions;
  initialId: string | null;
}

/** The updates window: the parts in the sidebar, the chosen one's page, the footer under both. */
export function UpdatesWindow({ store, fetched, actions, initialId }: Props): React.JSX.Element | null {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useSyncExternalStore(fetched.subscribe, fetched.revision);
  // Held from the first: a look that finds something moves the list, never the page being read.
  const [chosen, setChosen] = useState(() => initialId ?? snapshot.parts[0]?.id ?? null);
  const [selections, setSelections] = useState(0);
  const part = snapshot.parts.find((each) => each.id === chosen) ?? snapshot.parts[0];
  const waiting = part?.status === 'waiting' && part.published ? { repository: part.repository, installed: part.installed, published: part.published } : null;
  // Read once the entry is chosen, never before; a failed read is tried again when it is chosen again.
  useEffect(() => { if (waiting) fetched.load(waiting); }, [fetched, waiting?.repository, waiting?.installed, waiting?.published, selections]);
  if (!part) return null;
  const solo = snapshot.parts.length === 1;
  const waitingCount = snapshot.parts.filter((each) => each.status === 'waiting').length;
  return <div className="atlas-updates" data-solo={solo || undefined}>
    {!solo && <UpdatesSidebar snapshot={snapshot} selected={part.id} onSelect={(next) => { setChosen(next.id); setSelections((count) => count + 1); }} onCheckAgain={actions.checkAgain} />}
    <PartPage part={part} solo={solo} fetched={waiting ? fetched.get(waiting) : undefined}
      onInstall={(each) => { actions.install(each, waitingCount); actions.close(); }}
      onUpdateAtlas={() => { actions.updateAtlas(); actions.close(); }} />
    <UpdatesFooter showAfterUpdates={snapshot.showAfterUpdates} onShowAfterUpdates={actions.setShowAfterUpdates} onClose={actions.close} />
  </div>;
}
