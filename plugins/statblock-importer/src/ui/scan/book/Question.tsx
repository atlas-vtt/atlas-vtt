import React, { useId } from 'react';
import { t } from '../../../i18n';
import { askedValue } from '../../../teach/teachMachine';
import { Button } from '../../common/primitives';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { useChecks } from './useChecks';
import { useSubject } from './useSubject';
import { ValueCard } from './ValueCard';

/** Whether the statblock shown is one, asked of the user. */
function BoxQuestion(): React.JSX.Element {
  const { teacher } = useBookWork();
  const question = useId();
  return (
    <div className="asi-question" role="group" aria-labelledby={question}>
      <p id={question} className="asi-question__text">{t('teach.ask')}</p>
      <div className="asi-question__answers">
        <Button type="button" variant="secondary" size="sm" onClick={() => void teacher?.answer('yes')}>{t('teach.yes')}</Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => void teacher?.answer('no')}>{t('teach.no')}</Button>
      </div>
    </div>
  );
}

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
  if (subject.kind === 'box') return <BoxQuestion />;
  const { key } = subject;
  const check = asked?.statblockId === statblock.id && asked.key === key ? askedValue(state) : null;
  return <ValueCard key={`${statblock.id}\u0000${key}`} statblock={statblock} valueKey={key} check={check} followUp={subject.kind === 'own' ? subject.followUp : null} armed={subject.kind === 'own' && subject.followUp === null} />;
}
