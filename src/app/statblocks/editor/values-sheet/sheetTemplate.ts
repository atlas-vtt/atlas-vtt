import { useMemo } from 'react';
import type { App } from 'obsidian';
import { TemplateLibrary } from '../../library/TemplateLibrary';
import type { TemplateValueRead } from '../../library/templateFiles';
import { useTemplateLibrary } from '../../library/useTemplateLibrary';
import type { StatblockTemplate, TemplateId } from '../../model/templateTypes';

/** The template a sheet draws with: one of the library's, or one read from what its file would hold. */
export type SheetTemplate =
  | { kind: 'library'; id: TemplateId }
  | { kind: 'read'; read: TemplateValueRead };

/** What the sheet can draw with now. */
export type ShownTemplate =
  | { status: 'loading' }
  /** `newer`: made with a newer Atlas, so the template opens read-only (its values stay editable, as beside a note). */
  | { status: 'drawn'; template: StatblockTemplate; name: string; newer: boolean }
  /** The library, read to the end, holds no template of this id. */
  | { status: 'missing'; id: TemplateId }
  | { status: 'unreadable'; problems: readonly string[] };

/**
 * The sheet's template, a library template kept current as the library changes. Unlike the pane,
 * a sheet draws nothing in place of a template it lacks: its values may not match the auto template.
 */
export function useSheetTemplate(app: App, source: SheetTemplate): ShownTemplate {
  const id = source.kind === 'library' ? source.id : null;
  const library = useTemplateLibrary(id === null ? null : app);
  // Read again whenever the library's snapshot changes, which a saved template does too.
  const entry = useMemo(() => (id === null || library === null ? null : TemplateLibrary.forApp(app).get(id)), [app, library, id]);
  if (source.kind === 'read') {
    const { read } = source;
    // A template no file holds yet has no name of its own: the card is marked with its id.
    return 'problems' in read ? { status: 'unreadable', problems: read.problems } : { status: 'drawn', template: read.template, name: read.template.id, newer: read.status === 'newer' };
  }
  if (entry) return { status: 'drawn', template: entry.template, name: entry.name, newer: entry.status === 'newer' };
  if (library === null || library.loading) return { status: 'loading' };
  return { status: 'missing', id: source.id };
}
