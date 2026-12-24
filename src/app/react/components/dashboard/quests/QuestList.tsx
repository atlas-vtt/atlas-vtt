import React, { useEffect, useRef, useState } from 'react';
import type { App } from 'obsidian';
import { setQuestOrder } from '../../../../campaigns/quests/questNotes';
import type { Quest } from '../../../../campaigns/quests/questTypes';
import { t } from '../../../../i18n';
import { runInBackground } from '../../../../utils/backgroundTask';
import { useRowDrag } from '../../../hooks/useRowDrag';

/** How long the order a drag left shows on its own, until the notes that were written are read back. */
const WRITTEN_MS = 3000;
/** Presses that are a control's own, never the start of a drag. */
const CONTROLS = 'input, textarea, [role="combobox"], [role="listbox"], .campaign-quest__status, .campaign-quest__menu';

export interface QuestListProps {
  app: App;
  /** The quests that stand side by side here, in their order. */
  quests: readonly Quest[];
  partsOf: (quest: Quest) => readonly Quest[];
  disabled: boolean;
  id?: string;
  /** A quest's row, given how deep it stands. */
  row: (quest: Quest, depth: number) => React.ReactNode;
  /** What stands at the end of a quest's parts, such as the field of a new one. */
  foot: (quest: Quest) => React.ReactNode;
  depth?: number;
}

const inOrder = (quests: readonly Quest[], paths: readonly string[] | null): readonly Quest[] =>
  paths === null ? quests : [...quests].sort((a, b) => paths.indexOf(a.path) - paths.indexOf(b.path));

/** Quests side by side, each with those that are part of it under it: a drag, or Alt with an arrow key, puts one in another place among its own and writes the order into their notes. */
export function QuestList({ app, quests, partsOf, disabled, id, row, foot, depth = 0 }: QuestListProps): React.JSX.Element {
  const list = useRef<HTMLUListElement>(null);
  const [put, setPut] = useState<readonly string[] | null>(null);
  const shown = inOrder(quests, put);
  if (put !== null && put.length === quests.length && put.every((path, at) => quests[at]?.path === path)) setPut(null);
  useEffect(() => {
    if (put === null) return undefined;
    const timer = window.setTimeout(() => setPut(null), WRITTEN_MS);
    return () => window.clearTimeout(timer);
  }, [put]);

  const move = (from: number, to: number): void => {
    const moved = shown[from];
    if (moved === undefined || shown[to] === undefined || from === to) return;
    const others = shown.filter((quest) => quest !== moved);
    const next = [...others.slice(0, to), moved, ...others.slice(to)];
    setPut(next.map((quest) => quest.path));
    runInBackground(setQuestOrder(app, next), 'Writing the order of the quests', t('quest.writeFailed'));
  };
  const drag = useRowDrag(() => [...list.current?.children ?? []], move, { axis: 'vertical' });

  return (
    <ul ref={list} id={id} className="campaign-quests__list">
      {shown.map((quest, at) => {
        const parts = partsOf(quest);
        const offset = drag.offsetOf(at);
        return (
          <li
            key={quest.path}
            className={`campaign-quests__item${drag.held === at ? ' is-held' : ''}${drag.settling ? ' is-settling' : ''}`}
            style={offset === undefined ? undefined : { translate: offset }}
            onPointerDown={(event) => {
              // A part is carried by itself, not with the quest it is part of
              event.stopPropagation();
              if (!disabled && !(event.target as Element).closest(CONTROLS)) drag.onPointerDown(at, event);
            }}
            onPointerMove={drag.onPointerMove}
            onPointerUp={drag.onPointerUp}
            onPointerCancel={drag.onPointerCancel}
            onKeyDown={(event) => {
              if (disabled || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
              event.preventDefault();
              event.stopPropagation();
              move(at, at + (event.key === 'ArrowDown' ? 1 : -1));
            }}
          >
            {row(quest, depth)}
            {parts.length > 0 && <QuestList app={app} quests={parts} partsOf={partsOf} disabled={disabled} row={row} foot={foot} depth={depth + 1} />}
            {foot(quest)}
          </li>
        );
      })}
    </ul>
  );
}
