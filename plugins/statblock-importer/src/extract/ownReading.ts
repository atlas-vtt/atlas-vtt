import type { OwnReading } from '../ownSchema/bookSchemaRecord';
import { t } from '../i18n';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { withoutExtension } from '../scanJob/noteNames';
import type { ExtractionDeps } from './Extraction';

/** How a Book no profile knows is read by what it prints: its name and the user's words for its templates, and the templates its `draft`, else its kept Reading, already uses. */
export function ownReadingOf({ pdf, unnamed, document, reading }: Pick<ExtractionDeps, 'pdf' | 'unnamed' | 'document' | 'reading'>, draft: BookDraft | null): OwnReading {
  return {
    name: withoutExtension(pdf.fileName) || unnamed,
    schema: draft?.schema ?? reading.schema,
    labels: { 'hit-points': t('token.hitPoints'), armour: t('token.armour'), initiative: t('token.initiative') },
    pictured: (document.info.textCoverage.scanned?.length ?? 0) > 0,
  };
}
