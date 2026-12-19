import type { Extraction } from '../extract/Extraction';
import type { TokenWork } from '../tokens/TokenWork';
import type { BookSession } from './BookSession';

/**
 * What a Book's panel works on beside reading it, around its Draft: its extraction of statblocks, or in a build that
 * extracts none, its token making. Both keep the Draft in one store and change it through one `ScanBook`.
 */
export type BookWork = Extraction | TokenWork;

/** A session's work, for what extraction and token making share: its extraction, else its token making, where it has one. */
export function workOf(session: Pick<BookSession, 'extraction' | 'tokens'>): BookWork | null {
  return session.extraction ?? session.tokens;
}
