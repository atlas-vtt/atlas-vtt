// @vitest-environment jsdom
import postcss from 'postcss';
import { expect, it } from 'vitest';
import { cascaded, specificity } from './cascade';

it('weighs a selector as a browser does', () => {
  expect(['.a .b', '.a:where(.x .y) .b', ':is(#a, .b) p', '.a[data-x="1"]', 'a::before', '.a:hover', 'div > p.c', '.a:not(.b, #c)'].map(specificity)).toEqual([
    [0, 2, 0], [0, 2, 0], [1, 0, 1], [0, 2, 0], [0, 0, 2], [0, 2, 0], [0, 1, 2], [1, 1, 0],
  ]);
});

it('takes the heavier rule over the later one, the inline style over both, and !important over that', () => {
  document.body.innerHTML = '<div class="a"><p class="b" style="width: 9px; height: 1px"></p></div>';
  const css = postcss.parse('.a .b { max-width: 460px; width: 10px; height: 2px !important } .b { max-width: 900px } @media (hover: none) { .b { color: red } }');
  expect(cascaded(document.querySelector<HTMLElement>('.b')!, css, ['max-width', 'width', 'height', 'color'])).toEqual({ 'max-width': '460px', width: '9px', height: '2px', color: null });
});
