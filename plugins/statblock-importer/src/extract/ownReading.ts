import { ofKinds, type OwnReading } from '../ownSchema/bookSchemaRecord';
import { tokenLabels } from '../ownSchema/tokenLabels';
import { worked } from '../scanJob/book/ownWork';
import { holdsReading } from '../scanJob/book/tokenDraft';
import { withoutExtension } from '../scanJob/noteNames';
import { readingRoute } from '../scanJob/reading/readingRoute';
import type { ExtractionDeps } from './Extraction';
import type { ExtractionState } from './extractionState';

type Worked = Pick<ExtractionState, 'draft' | 'teach'>;

/** The Book was read into the vault's templates when the user worked on it, and goes on so. A box just drawn is not read into any yet. */
function readIntoVault({ draft, teach }: Worked): boolean {
  if (!draft || !holdsReading(draft) || draft.schema) return false;
  return teach.fixes.length > 0 || draft.saved.length > 0 || draft.statblocks.some((statblock) => Object.keys(statblock.read).length > 0 && (statblock.included || worked(statblock, draft)));
}

/**
 * How a Book no profile knows is read by what it prints: its name and the user's words for its templates, and the
 * templates its Draft, else its kept Reading, already uses; `null` for one that goes on in the vault's templates.
 */
export function ownReadingOf({ pdf, unnamed, document, reading }: Pick<ExtractionDeps, 'pdf' | 'unnamed' | 'document' | 'reading'>, state: Worked): OwnReading | null {
  if (readIntoVault(state)) return null;
  const schema = state.draft?.schema ?? reading.schema;
  return {
    name: withoutExtension(pdf.fileName) || unnamed,
    schema: schema && ofKinds(schema),
    labels: tokenLabels(),
    pictured: readingRoute(document.info).kind === 'scan' && (document.info.textCoverage.scanned?.length ?? 0) > 0,
  };
}
