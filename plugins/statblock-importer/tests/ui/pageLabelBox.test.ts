import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('the bar\'s page label, which a press turns into a field', () => {
  it('has the field\'s box, so its ground is as large as the field that follows', () => {
    const label = declarations('.asi-importer button.asi-book-bar__where');
    const field = declarations('.asi-importer .asi-book-bar__page-field');
    for (const each of ['height: var(--input-height)', 'padding: 0 8px', 'border-radius: 10px']) expect([label.includes(each), field.includes(each)], each).toEqual([true, true]);
    // The room of the field's edge, drawn none: the text stands where the field's text will.
    expect(label).toContain('border: 1px solid transparent');
  });

  it('shows under the pointer and while pressed that it can be pressed', () => {
    expect(declarations('.asi-importer button.asi-book-bar__where:hover')).toContain('background: var(--background-modifier-hover)');
    expect(declarations('.asi-importer button.asi-book-bar__where:active').some((each) => each.startsWith('background: var(--background-modifier-active-hover'))).toBe(true);
  });
});
