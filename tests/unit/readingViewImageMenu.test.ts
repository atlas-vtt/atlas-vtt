// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Menu } from 'obsidian';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { ImageDisplayService } from '../../src/app/services/ImageDisplayService';

const ART = 'Art/handout.png';
const EMBED = `<div class="internal-embed media-embed image-embed is-loaded" src="handout.png" alt="handout.png"><img alt="handout.png" src="app://local/${ART}"></div>`;

const READING_VIEW = `<div class="workspace-leaf"><div class="view-content"><div class="markdown-reading-view"><div class="markdown-preview-view markdown-rendered"><div class="markdown-preview-sizer"><p>${EMBED}</p></div></div></div></div></div>`;
const HOVER_PREVIEW = `<div class="popover hover-popover"><div class="markdown-embed"><div class="markdown-embed-content"><div class="markdown-preview-view markdown-rendered"><div class="markdown-preview-sizer"><p>${EMBED}</p></div></div></div></div></div>`;
const LIVE_PREVIEW = `<div class="workspace-leaf"><div class="view-content"><div class="markdown-source-view is-live-preview"><div class="cm-content">${EMBED}</div></div></div></div>`;
const CANVAS_NODE = `<div class="canvas-node"><div class="canvas-node-content markdown-embed"><div class="markdown-preview-view markdown-rendered"><p>${EMBED}</p></div></div></div>`;

/** Lays `html` out and right-clicks its image; Obsidian's own handler on the note (its lightbox) skips a prevented click. */
function rightClickImage(html: string): { prevented: boolean; obsidianOpened: boolean } {
  document.body.innerHTML = html;
  let obsidianOpened = false;
  document.body.querySelector('.markdown-preview-sizer, .markdown-preview-view, .cm-content')
    ?.addEventListener('contextmenu', (event) => { obsidianOpened = !event.defaultPrevented; });
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  document.body.querySelector('img')?.dispatchEvent(event);
  return { prevented: event.defaultPrevented, obsidianOpened };
}

/** The titles of the Obsidian menu shown, or null when none was. */
function shownMenu(): string[] | null {
  return Menu.shown?.items.map((item) => item.title) ?? null;
}

function service(): InstanceType<typeof ImageDisplayService> {
  const { app } = createInMemoryApp({ files: { [ART]: '' } });
  const images = new ImageDisplayService(app, { open: () => {} });
  images.registerContextMenu();
  return images;
}

afterEach(() => {
  document.body.empty();
  Menu.shown = null;
});

describe('the image menu on a note in Reading view', () => {
  it.each([
    ['a note in Reading view', READING_VIEW],
    ['a link\'s hover preview', HOVER_PREVIEW],
  ])('offers to show an embedded image on the player view in %s, instead of Obsidian\'s lightbox', (_place, html) => {
    const images = service();
    const { prevented, obsidianOpened } = rightClickImage(html);

    expect(prevented).toBe(true);
    expect(obsidianOpened).toBe(false);
    expect(shownMenu()).toEqual(expect.arrayContaining(['Display on player view', 'Create Atlas map from image']));
    images.destroy();
  });

  it.each([
    ['Live Preview, where Obsidian\'s own menu carries the entry', LIVE_PREVIEW],
    ['a canvas card, whose own menu stays', CANVAS_NODE],
  ])('leaves the right-click to Obsidian in %s', (_place, html) => {
    const images = service();
    const { prevented, obsidianOpened } = rightClickImage(html);

    expect(prevented).toBe(false);
    expect(obsidianOpened).toBe(true);
    expect(shownMenu()).toBeNull();
    images.destroy();
  });

  it('leaves an image from the web to Obsidian', () => {
    const images = service();
    const { prevented } = rightClickImage(READING_VIEW.replace(`app://local/${ART}`, 'https://example.com/map.png').replace('src="handout.png"', 'src="https://example.com/map.png"'));

    expect(prevented).toBe(false);
    expect(shownMenu()).toBeNull();
    images.destroy();
  });
});
