import React, { useContext } from 'react';
import { ListFilter } from 'lucide-react';
import { t } from '../../i18n';
import { ALL_CONTENTS, PAGES_CONTENTS, type ContentsChoices, type ContentsView } from '../../read/contentsViews';
import { PortalContext } from '../common/PortalRoot';
import { ActionMenu, Button, type MenuEntry } from '../common/primitives';

const same = (a: ContentsView, b: ContentsView): boolean => a.kind === b.kind && (a.kind !== 'index' || (b.kind === 'index' && a.at === b.at));

/**
 * What the contents list shows, chosen from an Atlas-styled menu at the end of its search: all of the book's entries,
 * its chapters alone, one of the book's own lists (an index of its creatures) under the name the book gives it, or page
 * thumbnails. Hidden where the book has no outline, so Contents shows page thumbnails alone.
 */
export function ContentsFilter({ choices, view, onView }: { choices: ContentsChoices; view: ContentsView; onView: (view: ContentsView) => void }): React.JSX.Element | null {
  const portal = useContext(PortalContext);
  if (!choices.outline) return null;
  const label = t('reader.contents.filter');
  const entries: MenuEntry[] = [];
  const add = (id: string, title: string, to: ContentsView): void => {
    entries.push({ kind: 'item', id, label: title, checked: same(view, to), onSelect: () => onView(to) });
  };
  add('all', t('reader.contents.all'), ALL_CONTENTS);
  if (choices.chapters) add('chapters', t('reader.contents.chapters'), { kind: 'chapters' });
  if (choices.indexes.length > 0) entries.push({ kind: 'separator', id: 'sep-indexes' });
  for (const { at, title } of choices.indexes) add(`index:${at}`, title || t('reader.contents.untitled'), { kind: 'index', at });
  entries.push({ kind: 'separator', id: 'sep-pages' });
  add('pages', t('reader.contents.pages'), PAGES_CONTENTS);
  return (
    <ActionMenu label={label} entries={entries} portal={portal} align="start" side="bottom">
      <Button type="button" variant="ghost" size="icon" className="asi-reader-side__filter" aria-label={label} data-on={view.kind === 'all' ? undefined : ''}>
        <ListFilter aria-hidden />
      </Button>
    </ActionMenu>
  );
}
