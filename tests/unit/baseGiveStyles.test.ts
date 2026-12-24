import { expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import * as sass from 'sass';

it('ends an item\'s name before its give button: Bases lets a long one run on over the room the cell keeps', () => {
  const css = sass.compile(fileURLToPath(new URL('../../src/app/loot/base-give.scss', import.meta.url))).css;
  const name: Record<string, string> = {};
  postcss.parse(css).walkRules(/\.internal-link$/, (rule) => rule.walkDecls(({ prop, value }) => void (name[prop] = value)));
  expect(name).toMatchObject({ 'min-width': '0', overflow: 'hidden', 'text-overflow': 'ellipsis' });
});
