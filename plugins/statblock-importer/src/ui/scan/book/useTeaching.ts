import type React from 'react';
import { useEffect, useRef } from 'react';
import type { Crop } from '../../../scanJob/book/bookDraft';
import { sameRect } from '../../../scanJob/book/statblockParts';
import type { BookTeacher } from '../../../teach/BookTeacher';
import { usePageCount } from '../../panel/PanelContext';
import { useExtraction, useExtractionState, useTeaches } from '../useExtraction';
import { useDraft } from './BookContext';
import { useSubject } from './useSubject';
import type { BoxPurpose, ViewerAction, ViewerState } from './viewerState';

/** A statblock's box drawn while teaching: the statblock asked about boxed anew, another part of the statblock drawn last (Shift), or a new statblock. */
export function teachBox(teacher: BookTeacher, purpose: Exclude<BoxPurpose, 'add'>, crop: Crop, shift: boolean): Promise<void> {
  if (shift) return teacher.addPart(crop);
  return purpose === 'adjust' ? teacher.adjust(crop) : teacher.box(crop);
}

/**
 * Teaching as the book view follows it: it goes on where it was left when the view opens, and the view
 * turns to each question whether a box is a statblock once the user is not drawing anything, showing its
 * statblock in the strip, unless the step that asks it was started by a fix, or it is the quiet read's as the book opens,
 * or the user is about a value of their own: they stay where they are, and Next to check comes to the question. A
 * question about a value leaves the view where the user is: teaching arms the page to point at the value's words, its
 * region lit, while it is what the screen is about (`subject.ts`), and lets go of its arming once it is not.
 */
export function useTeaching(viewer: ViewerState, dispatch: React.Dispatch<ViewerAction>): void {
  const { teacher } = useExtraction();
  const teaches = useTeaches();
  const draft = useDraft();
  const pageCount = usePageCount();
  const question = useExtractionState((state) => (state.teach.state.phase.kind === 'asking' ? state.teach.state.phase.question : null));
  const free = viewer.mode === 'statblocks' && (viewer.tool.kind === 'browse' || viewer.tool.kind === 'point');
  const turnedTo = useRef<string | null>(null);
  const fixes = useExtractionState((state) => state.teach.fixes);
  const step = useExtractionState((state) => state.teach.state.step);
  const knownFixes = useRef(fixes);
  const fixedAt = useRef<number | null>(null);
  const statblocks = useRef(draft.statblocks);
  statblocks.current = draft.statblocks;
  const subject = useSubject(viewer);
  const own = subject?.kind === 'own';

  useEffect(() => {
    if (teaches) void teacher?.resume();
  }, [teacher, teaches]);

  useEffect(() => {
    const known = knownFixes.current;
    if (fixes.length === known.length && fixes.every((fix, at) => fix === known[at])) return;
    knownFixes.current = fixes;
    fixedAt.current = step;
  }, [fixes, step]);

  const key = question ? JSON.stringify(question) : null;
  useEffect(() => {
    if (question?.kind !== 'statblock' || !free || turnedTo.current === key) return;
    turnedTo.current = key;
    if (own || fixedAt.current === step || step === 0) return;
    const first = question.candidate.parts[0];
    if (!first) return;
    const shown = statblocks.current.find((statblock) => statblock.page === first.page && sameRect(statblock.rect, first.rect));
    dispatch({ type: 'goto', page: first.page, pageCount, ...(shown ? { show: shown.id } : {}) });
  }, [question, key, free, own, dispatch, pageCount, step]);

  // Looked at again whenever the subject changes or a drag ends: teaching's question is armed once nothing of the user's stands.
  const taught = subject?.kind === 'value' && subject.asked ? subject : null;
  const [taughtId, taughtKey] = [taught?.statblockId ?? null, taught?.key ?? null];
  const about = subject === null ? null : subject.kind === 'box' ? 'box' : `${subject.kind}\u0000${subject.statblockId}\u0000${subject.key}`;
  const dragging = viewer.tool.kind === 'point' && viewer.tool.drag !== null;
  useEffect(() => {
    dispatch({ type: 'teachArm', value: taughtId !== null && taughtKey !== null ? { statblockId: taughtId, key: taughtKey } : null });
  }, [about, dragging, taughtId, taughtKey, dispatch]);
}
