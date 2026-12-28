import { globSync } from 'node:fs';
import { compile } from 'sass';
import { describe, expect, it } from 'vitest';

const SHEETS = globSync('src/app/react/components/inventory/*.scss');

describe('the inventory\'s stylesheets', () => {
  // `.row:hover &` inside `.atlas-vtt-plugin { … }` asks for the plugin's root within the row, which matches nothing:
  // what shows under the pointer then never shows.
  it.each(SHEETS)('%s asks for the plugin\'s root around its parts, never inside one', (sheet) => {
    const selectors = (compile(sheet).css.match(/[^{}]+(?=\{)/g) ?? []).flatMap((list) => list.split(',').map((selector) => selector.trim()));
    expect(selectors.length).toBeGreaterThan(0);
    const around = selectors.flatMap((selector) => /^(.+?)\s\.atlas-vtt-plugin/.exec(selector)?.[1] ?? []);
    expect(around.filter((outer) => !/^(body|:root|:where)/.test(outer))).toEqual([]);
  });
});
