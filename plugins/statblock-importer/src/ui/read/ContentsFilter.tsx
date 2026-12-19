import React from 'react';
import { Menu } from 'obsidian';
import { ListFilter } from 'lucide-react';
import { t } from '../../i18n';
import { ALL_CONTENTS, type ContentsChoices, type ContentsView } from '../../read/contentsViews';
import { Button, LabelTooltip } from '../common/primitives';

const same = (a: ContentsView, b: ContentsView): boolean => a.kind === b.kind && (a.kind !== 'index' || (b.kind === 'index' && a.at === b.at));

/**
 * What the contents list shows, chosen from a menu at the end of its search: all of the book's entries, its chapters
 * alone, or one of the book's own lists (an index of its creatures) under the name the book gives it. Nothing where
 * the outline offers no choice.
 */
export function ContentsFilter({ choices, view, onView }: { choices: ContentsChoices; view: ContentsView; onView: (view: ContentsView) => void }): React.JSX.Element | null {
  if (!choices.chapters && choices.indexes.length === 0) return null;
  const label = t('reader.contents.filter');
  const open = (anchor: HTMLElement): void => {
    const menu = new Menu();
    const add = (title: string, to: ContentsView): void => void menu.addItem((item) => item.setTitle(title).setChecked(same(view, to)).onClick(() => onView(to)));
    add(t('reader.contents.all'), ALL_CONTENTS);
    if (choices.chapters) add(t('reader.contents.chapters'), { kind: 'chapters' });
    if (choices.indexes.length > 0) menu.addSeparator();
    for (const { at, title } of choices.indexes) add(title || t('reader.contents.untitled'), { kind: 'index', at });
    const bounds = anchor.getBoundingClientRect();
    menu.showAtPosition({ x: bounds.left, y: bounds.bottom }, anchor.doc);
  };
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="asi-reader-side__filter" aria-label={label} aria-haspopup="menu" data-on={view.kind === 'all' ? undefined : ''} onClick={(event) => open(event.currentTarget)}>
        <ListFilter aria-hidden />
      </Button>
    </LabelTooltip>
  );
}
