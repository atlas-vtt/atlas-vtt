// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { selectedChars } from '../../src/ui/read/domSelection';
import '../support/obsidianDom';

/** A text layer as the reader sets it: a span per word with the index of its first character, a break after each line. */
function layer(): HTMLElement {
  const root = document.body.createDiv({ cls: 'asi-reader-text' });
  for (const [first, text] of [[0, 'Open '], [5, 'the '], [9, 'gate']] as const) {
    const span = root.createDiv({ cls: 'asi-reader-text__span', text });
    span.setAttribute('data-first', String(first));
  }
  root.append(document.createElement('br'));
  const next = root.createDiv({ cls: 'asi-reader-text__span', text: 'of the mill' });
  next.setAttribute('data-first', '13');
  return root;
}

function select(start: Node, startOffset: number, end: Node, endOffset: number): Selection {
  const selection = document.getSelection();
  if (!selection) throw new Error('no selection');
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  selection.removeAllRanges();
  selection.addRange(range);
  return selection;
}

describe('a selection over the text layer', () => {
  it('covers the page\'s characters from inside one word to inside a word of the next line', () => {
    const root = layer();
    const spans = root.querySelectorAll('.asi-reader-text__span');
    const the = spans[1]?.firstChild;
    const mill = spans[3]?.firstChild;
    if (!the || !mill) throw new Error('no text');
    expect(selectedChars(root, select(the, 1, mill, 6))).toEqual({ from: 6, to: 19 });
  });

  it('covers whole words where it starts or ends between them, and nothing while collapsed or elsewhere', () => {
    const root = layer();
    expect(selectedChars(root, select(root, 1, root, 3))).toEqual({ from: 5, to: 13 });
    const word = root.querySelector('.asi-reader-text__span')?.firstChild;
    if (!word) throw new Error('no text');
    expect(selectedChars(root, select(word, 2, word, 2))).toBeNull();
    const outside = document.body.createDiv({ text: 'elsewhere' });
    const text = outside.firstChild;
    if (!text) throw new Error('no text');
    expect(selectedChars(root, select(text, 0, text, 4))).toBeNull();
  });
});
