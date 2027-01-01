import type { SavingState } from '../../../extract/extractionState';
import { formatList, t } from '../../../i18n';

/** Paths named one by one in a line about files. */
const NAMED_PATHS = 3;

export function named(paths: readonly string[]): string {
  const shown = paths.slice(0, NAMED_PATHS);
  return formatList(paths.length > shown.length ? [...shown, t('scan.fit.lackMore', { count: paths.length - shown.length })] : shown);
}

/** What an import could not do; `null` where it did all, or runs. */
export function savingText(saving: SavingState): string | null {
  switch (saving.kind) {
    case 'failed': return t('book.saveFailed', { message: saving.message });
    case 'partial': return t('book.savePartial', { count: saving.failed.length, files: named(saving.failed.map((file) => file.path)) });
    default: return null;
  }
}
