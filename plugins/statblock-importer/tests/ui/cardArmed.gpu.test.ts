import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';

/**
 * A question's card standing over the words of the value armed for pointing, laid out by the importer's stylesheet: a
 * press on the card's body lands on the page, where the drag over the words starts, and a press on its buttons lands on
 * them; on a page not armed the card takes a press on its body.
 */

function book(drawing: string | null): HTMLElement {
  const root = document.createElement('div');
  root.className = 'asi-importer asi-view';
  root.style.cssText = 'position: fixed; left: 0; top: 0; width: 900px; height: 700px';
  root.innerHTML = `
    <div class="asi-book-page" ${drawing ? `data-drawing="${drawing}"` : ''} style="width: 600px; height: 600px">
      <div class="asi-teach-card asi-value-card" role="group" style="left: 40px; top: 40px">
        <p class="asi-value-card__field">Name</p>
        <p class="asi-teach-card__question">Read here</p>
        <div class="asi-teach-card__answers"><button type="button">Right</button><button type="button">Empty</button></div>
        <div class="asi-value-card__type"><input class="asi-value-card__input" aria-label="Name"><button type="button" disabled>Set</button></div>
      </div>
    </div>`;
  document.body.append(root);
  return root;
}

const middle = (element: Element | null): Element | null => {
  const box = element?.getBoundingClientRect();
  return box ? document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2) : null;
};

beforeAll(async () => {
  await page.viewport(1000, 800);
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('a card over the words of the value armed for pointing', () => {
  it('lets a press on its body through to the page, where the drag starts, and takes a press on its button and its input', () => {
    const root = book('point');
    expect(middle(root.querySelector('.asi-teach-card__question'))).toBe(root.querySelector('.asi-book-page'));
    expect(middle(root.querySelector('.asi-value-card__field'))).toBe(root.querySelector('.asi-book-page'));
    expect(middle(root.querySelector('button'))).toBe(root.querySelector('button'));
    expect(middle(root.querySelector('input'))).toBe(root.querySelector('input'));
  });

  it('takes a press in the gap between two of its buttons, and between its input and the button beside it, on the card', () => {
    const root = book('point');
    const between = (row: string): Element | null => {
      const [first, second] = [...root.querySelectorAll(`${row} > *`)].map((each) => each.getBoundingClientRect());
      return first && second && second.left > first.right ? document.elementFromPoint((first.right + second.left) / 2, (first.top + first.bottom) / 2) : null;
    };
    expect(between('.asi-teach-card__answers')).toBe(root.querySelector('.asi-teach-card__answers'));
    expect(between('.asi-value-card__type')).toBe(root.querySelector('.asi-value-card__type'));
  });

  it('takes a press on its body on a page not armed, and while a statblock\'s box is drawn', () => {
    for (const drawing of [null, 'box']) {
      const root = book(drawing);
      expect(middle(root.querySelector('.asi-teach-card__question'))).toBe(root.querySelector('.asi-teach-card__question'));
      root.remove();
    }
  });
});
