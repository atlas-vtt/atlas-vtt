import type { ExtractionState } from '../extract/extractionState';
import type { BookCorrection } from '../ownSchema/bookCorrection';
import { correctionResult } from '../ownSchema/correctionResult';
import type { BookDraft } from '../scanJob/book/bookDraft';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import type { TeachReply } from '../worker/protocol';
import type { BookTeaching } from './bookTeaching';
import { fixResult } from './fixResult';

type TeachView = ExtractionState['teach'];

/** What of a teaching the screen lists. */
export const taughtIn = ({ fixes = [], corrections = [] }: BookTeaching): Pick<TeachView, 'fixes' | 'corrections'> => ({ fixes, corrections });

/** What `made`, taught last, did in the reading `reply` laid over the draft `before`, now `after`; `null` where that is not known. */
export function resultOf(made: FieldFix | BookCorrection, teaching: BookTeaching, reply: TeachReply, before: BookDraft | null, after: BookDraft | null): TeachView['result'] {
  if (!before || !after) return null;
  return 'correction' in made ? correctionResult(made, before, after) : fixResult(made, teaching.fixes ?? [], reply.fixes, before, after);
}
