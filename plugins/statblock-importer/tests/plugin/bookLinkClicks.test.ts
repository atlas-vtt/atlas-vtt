// @vitest-environment jsdom
import { App, TFile } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { bookLinkOf, type BookLinkWays } from '../../src/plugin/bookLinkClicks';
import { linkTextAt, splitLinkText } from '../../src/plugin/noteLinks';
import '../support/obsidianDom';

describe('a link in a note\'s source', () => {
  const line = 'See [[Books/Deep.pdf#page=12|the deep]] and [the gate](Books/Old%20Mill.pdf#page=3&rect=1,2,3,4) here.';

  it('is the wikilink or Markdown link the click lands in', () => {
    expect(linkTextAt(line, line.indexOf('the deep'))).toBe('Books/Deep.pdf#page=12');
    expect(linkTextAt(line, line.indexOf('the gate'))).toBe('Books/Old Mill.pdf#page=3&rect=1,2,3,4');
    expect(linkTextAt(line, 1)).toBeNull();
    expect(linkTextAt('[x](<Books/A b.pdf#page=2>)', 2)).toBe('Books/A b.pdf#page=2');
  });

  it('splits into its path and its subpath', () => {
    expect(splitLinkText('Books/Deep.pdf#page=12')).toEqual({ path: 'Books/Deep.pdf', subpath: 'page=12' });
    expect(splitLinkText('Books/Deep.pdf')).toEqual({ path: 'Books/Deep.pdf', subpath: '' });
  });
});

/** A link as reading view renders it. */
function readingLink(href: string): HTMLElement {
  const anchor = document.body.createDiv({ cls: 'internal-link' });
  const link = document.createElementNS('http://www.w3.org/1999/xhtml', 'a');
  link.className = 'internal-link';
  link.setAttribute('data-href', href);
  anchor.replaceWith(link);
  return link as HTMLElement;
}

describe('a click on a link in reading view', () => {
  function fixture(enabled = true): { app: App; anchor: HTMLElement; ways: BookLinkWays } {
    const app = new App();
    const pdf = Object.assign(new TFile(), { path: 'Books/Deep.pdf', extension: 'pdf' });
    app.workspace = { getLeavesOfType: () => [], getActiveFile: () => null } as unknown as App['workspace'];
    app.metadataCache = { getFirstLinkpathDest: (path: string) => (path === 'Books/Deep.pdf' ? pdf : null) } as unknown as App['metadataCache'];
    const anchor = readingLink('Books/Deep.pdf#page=12&rect=72,500,300,540');
    const ways: BookLinkWays = { enabled: () => enabled, bookOf: (file) => (file.path === 'Books/Deep.pdf' ? 'f00d' : null), lostAt: (path) => (path === 'Books/Gone.pdf' ? 'dead' : null), openAt: () => undefined };
    return { app, anchor, ways };
  }

  it('opens a library book at the link\'s place', () => {
    const { app, anchor, ways } = fixture();
    const click = new MouseEvent('click', { button: 0 });
    Object.defineProperty(click, 'target', { value: anchor.createDiv() });
    expect(bookLinkOf(app, click, ways)).toEqual({ sha256: 'f00d', subpath: 'page=12&rect=72,500,300,540' });
  });

  it('opens a book whose PDF is missing, where the link finds no file but the book\'s PDF last lay there', () => {
    const { app, ways } = fixture();
    const click = new MouseEvent('click', { button: 0 });
    Object.defineProperty(click, 'target', { value: readingLink('Books/Gone.pdf#page=3') });
    expect(bookLinkOf(app, click, ways)).toEqual({ sha256: 'dead', subpath: 'page=3' });
  });

  it('is left to Obsidian with Mod held, with the middle button, with the setting off, and for a PDF no book has', () => {
    const { app, anchor, ways } = fixture();
    const at = (init: MouseEventInit, target: Element = anchor): MouseEvent => {
      const event = new MouseEvent('click', init);
      Object.defineProperty(event, 'target', { value: target });
      return event;
    };
    expect(bookLinkOf(app, at({ button: 0, ctrlKey: true, metaKey: true }), ways)).toBeNull();
    expect(bookLinkOf(app, at({ button: 1 }), ways)).toBeNull();
    expect(bookLinkOf(app, at({ button: 0 }), { ...ways, enabled: () => false })).toBeNull();
    const other = readingLink('Notes/Elsewhere.pdf#page=1');
    expect(bookLinkOf(app, at({ button: 0 }, other), ways)).toBeNull();
    expect(bookLinkOf(app, at({ button: 0 }, readingLink('Notes/Gone.md')), ways)).toBeNull();
  });
});
