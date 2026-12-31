import React from 'react';
import { askedValue } from '../../../teach/teachMachine';
import { useExtractionState } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { useChecks } from './useChecks';
import { useSubject } from './useSubject';
import { ValueCard } from './ValueCard';

/**
 * The one question of what the screen is about (`subject.ts`), at the foot of the strip under the sheet it asks about:
 * never over the page, where it would hide the print it is about.
 */
export function Question(): React.JSX.Element | null {
  const { viewer } = useBookView();
  const draft = useDraft();
  const state = useExtractionState((each) => each.teach.state);
  const { asked } = useChecks();
  const subject = useSubject(viewer);
  const statblock = draft.statblocks.find((each) => each.id === subject?.statblockId);
  if (!subject || !statblock) return null;
  const { key } = subject;
  const check = asked?.statblockId === statblock.id && asked.key === key ? askedValue(state) : null;
  return <ValueCard key={`${statblock.id}\u0000${key}`} statblock={statblock} valueKey={key} check={check} followUp={subject.kind === 'own' ? subject.followUp : null} armed={subject.kind === 'own' && subject.followUp === null} />;
}
