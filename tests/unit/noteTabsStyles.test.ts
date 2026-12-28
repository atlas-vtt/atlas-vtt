import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import * as sass from 'sass';

/** The declarations of `property` in a stylesheet of the plugin, by the selectors that end in `part`. */
function declared(sheet: string, part: string, property: string): string[] {
  const css = sass.compile(fileURLToPath(new URL(`../../src/app/${sheet}`, import.meta.url))).css;
  const found: string[] = [];
  postcss.parse(css).walkDecls(property, ({ parent, value }) => {
    if (parent?.type === 'rule' && (parent as postcss.Rule).selectors.some((selector) => selector.replace(/\)$/, '').endsWith(part))) found.push(value);
  });
  return found;
}

describe('the stylesheet of the tabs beside a note', () => {
  it('limits the reader wherever it sizes it: Obsidian writes the reader\'s height on the element, and its last lines were cut off below the tabs', () => {
    const heights = declared('characters/noteTabs/note-tabs.scss', '.markdown-reading-view', 'height');
    expect(heights).toHaveLength(3);
    expect(declared('characters/noteTabs/note-tabs.scss', '.markdown-reading-view', 'max-height')).toEqual(heights.map((height) => (height === 'auto' ? 'none' : height)));
  });

  it('scrolls nothing in the open tab where the statblock stands above it: a scroller there kept the wheel from the view', () => {
    expect(declared('characters/noteTabs/note-tabs.scss', '.atlas-sb-note--stacked > .view-content .atlas-note-tabs__panel', 'overflow')).toEqual(['visible']);
  });

  it('gives the tabs\' track the tone of the choice that stands across the row', () => {
    const track = declared('packages/components/primitives/segmented-control.scss', '.atlas-segmented', 'background');
    expect(track).toHaveLength(1);
    expect(declared('characters/noteTabs/note-tabs.scss', '.atlas-note-tabs__bar', 'background')).toEqual(track);
  });
});
