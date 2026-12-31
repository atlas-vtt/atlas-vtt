// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { portalHost } from '../../src/app/host/portalHost';
import { screenTakesKey } from '../../src/app/react/components/dm-screen/screenKeys';

afterEach(() => { document.body.innerHTML = ''; });

/** The DM screen over the active map, as `DMScreen` stands in its leaf. */
function dmScreen(): HTMLElement {
  return document.body.createDiv({ cls: 'workspace-leaf mod-active' }).createDiv({ cls: 'atlas-dm-screen-wrapper' });
}

const takesArrow = (screen: HTMLElement): boolean => screenTakesKey(new KeyboardEvent('keydown', { key: 'ArrowRight' }), screen, undefined);

it.each([
  ['in the layer Atlas lays over the view for plugins', (screen: HTMLElement): HTMLElement => screen.parentElement!.createDiv({ cls: 'atlas-vtt-plugin atlas-plugin-overlay' })],
  ['elsewhere in the page', (): HTMLElement => document.body],
])('takes its keys while another plugin\'s element that calls itself a menu stands %s, open or not', (_, parent) => {
  const screen = dmScreen();
  parent(screen).createDiv({ attr: { role: 'menu' } });
  expect(takesArrow(screen)).toBe(true);
});

it.each([
  ['a context menu of Atlas', (): HTMLElement => portalHost().createDiv({ cls: 'atlas-ctx-menu', attr: { role: 'menu' } })],
  ['a menu inside the screen', (screen: HTMLElement): HTMLElement => screen.createDiv({ attr: { role: 'menu' } })],
  ['an Obsidian menu', (): HTMLElement => document.body.createDiv({ cls: 'menu' })],
])('leaves its keys to %s open over it', (_, open) => {
  const screen = dmScreen();
  const menu = open(screen);
  expect(takesArrow(screen)).toBe(false);
  menu.remove();
  expect(takesArrow(screen)).toBe(true);
});

it.each([
  ['hidden in a leaf not shown', (): HTMLElement => document.body.createDiv({ cls: 'workspace-leaf', attr: { style: 'display: none' } })],
  ['inside a rendered note', (): HTMLElement => document.body.createDiv({ cls: 'markdown-preview-view markdown-rendered' })],
])('takes its keys while an element of the class of Obsidian\'s menu stands %s, which is no open menu', (_, parent) => {
  const screen = dmScreen();
  parent().createDiv({ cls: 'menu' });
  expect(takesArrow(screen)).toBe(true);
});

it('takes arrows once the cheat sheet starts its exit, including its modal dialog', () => {
  const screen = dmScreen();
  const sheet = document.body.createDiv({ cls: 'atlas-hotkey-help' });
  sheet.createDiv({ attr: { 'aria-modal': 'true' } });
  expect(takesArrow(screen)).toBe(false);
  sheet.setAttribute('inert', '');
  expect(takesArrow(screen)).toBe(true);
});
