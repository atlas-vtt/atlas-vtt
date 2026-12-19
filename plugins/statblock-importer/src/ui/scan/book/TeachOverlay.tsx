import React, { useId, useRef } from 'react';
import type { Rect } from '../../../geometry/rect';
import { t } from '../../../i18n';
import { numbered } from '../../../scanJob/book/statblockParts';
import { regionOf } from '../../../scanJob/fieldRegions';
import type { BookTeacher } from '../../../teach/BookTeacher';
import { askedCandidate, askedValue } from '../../../teach/teachMachine';
import { unionAll } from '../../../geometry/rect';
import { Button } from '../../common/primitives';
import { placed, type PageSize } from '../../read/placed';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { useInView } from './cardInView';
import { cardPlace } from './cardPlace';
import { ValueCard } from './ValueCard';
import { armedValue, type ValueOf } from './subject';
import { useChecks } from './useChecks';
import { useSubject } from './useSubject';
import type { FollowUp } from './viewerState';

/** The question by the statblock asked about: is it one, as boxed? Adjust draws its box anew. */
function TeachCard({ teacher, rect, page, turned }: { teacher: BookTeacher; rect: Rect; page: PageSize; turned: boolean }): React.JSX.Element {
  const { dispatch } = useBookView();
  const question = useId();
  const root = useRef<HTMLDivElement>(null);
  const place = cardPlace(rect, page);
  const inView = useInView(root, rect.join(), turned, rect, page);
  return (
    // A press on the card is no box drawn on the page.
    <div ref={root} className="asi-teach-card" role="group" aria-labelledby={question} style={{ ...place.style, ...inView }} data-above={place.above || undefined} onPointerDown={(event) => event.stopPropagation()}>
      <p id={question} className="asi-teach-card__question">{t('teach.ask')}</p>
      <div className="asi-teach-card__answers">
        <Button type="button" variant="secondary" size="sm" onClick={() => void teacher.answer('yes')}>{t('teach.yes')}</Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => dispatch({ type: 'addBox', for: 'adjust' })}>{t('teach.adjust')}</Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => void teacher.answer('no')}>{t('teach.no')}</Button>
      </div>
    </div>
  );
}

/**
 * The card of a value the screen is about (`subject.ts`), on its statblock's page: by where the value was read, else by
 * the statblock's box, which is outlined so the eye knows where to look.
 */
function ValueQuestion({ page, size, value, followUp, armed }: { page: number; size: PageSize; value: ValueOf; followUp: FollowUp | null; armed: boolean }): React.JSX.Element | null {
  const { viewer } = useBookView();
  const draft = useDraft();
  const { state } = useExtractionState((each) => each.teach);
  const { asked } = useChecks();
  const statblock = draft.statblocks.find((each) => each.id === value.statblockId) ?? null;
  const { key } = value;
  if (statblock?.page !== page) return null;
  const region = unionAll(regionOf(statblock, key) ?? []);
  const forCheck = asked?.statblockId === statblock.id && asked.key === key ? askedValue(state) : null;
  return (
    <>
      {!region && <div className="asi-teach-asked" style={placed(statblock.rect, size)} aria-hidden="true" />}
      <ValueCard key={`${statblock.id}\u0000${key}`} statblock={statblock} valueKey={key} check={forCheck} followUp={followUp} size={size} rect={region ?? statblock.rect} turned={viewer.turn === page} armed={armed} />
    </>
  );
}

/**
 * What teaching a book draws over one of its pages: the parts of the statblock drawn last while
 * statblocks are drawn (one colour, numbered), the statblock asked about, framed, and the one card of what the screen is
 * about (`subject.ts`): the question whether that box is a statblock by its first part, or a value's.
 */
export function TeachOverlay({ page, size }: { page: number; size: PageSize }): React.JSX.Element | null {
  const { teacher } = useBookWork();
  const { viewer } = useBookView();
  const { state, drawing } = useExtractionState((each) => each.teach);
  const subject = useSubject(viewer);
  if (viewer.mode !== 'statblocks') return null;
  const { tool } = viewer;
  const boxing = tool.kind === 'box' && tool.for !== 'add';
  const grown = boxing && drawing ? numbered(drawing.parts).filter((part) => part.page === page) : [];
  const asked = teacher ? askedCandidate(state) : null;
  const first = subject?.kind === 'box' ? subject.candidate.parts[0] : undefined;
  return (
    <>
      {asked && numbered(asked.parts).filter((part) => part.page === page).map((part, at) => (
        <div key={`asked-${at}`} className="asi-teach-asked" style={placed(part.rect, size)} aria-hidden="true">
          {part.number !== null && <span className="asi-teach-number">{part.number}</span>}
        </div>
      ))}
      {grown.map((part, at) => (
        <div key={`part-${at}`} className="asi-teach-part" style={placed(part.rect, size)}>
          {part.number !== null && (
            <>
              <span className="asi-teach-number" aria-hidden="true">{part.number}</span>
              <span className="asi-visually-hidden">{t('teach.part', { number: part.number })}</span>
            </>
          )}
        </div>
      ))}
      {teacher && first?.page === page && <TeachCard teacher={teacher} rect={first.rect} page={size} turned={viewer.turn === page} />}
      {subject && subject.kind !== 'box' && <ValueQuestion page={page} size={size} value={subject} followUp={subject.kind === 'own' ? subject.followUp : null} armed={armedValue(subject) !== null} />}
    </>
  );
}
