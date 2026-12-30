// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { FieldValue } from '../../src/atlasModel/statblocks/model/templateTypes';
import { plainText, wordList } from '../../src/ui/scan/book/fieldValues';
import { LooseText } from '../../src/ui/scan/book/LooseText';
import { render } from '../panels/render';

let unmount = (): void => undefined;
afterEach(() => unmount());

/** A field over a value the test keeps as a draft would. */
function field(first: FieldValue, parse: (text: string) => FieldValue = plainText) {
  const held = { value: first, set: (_next: FieldValue): void => undefined };
  function Field(): React.JSX.Element {
    const [value, setValue] = useState(first);
    Object.assign(held, { value, set: setValue });
    return React.createElement(LooseText, { value, parse, label: 'Text', onChange: setValue });
  }
  const drawn = render(React.createElement(Field));
  unmount = drawn.unmount;
  const input = (): HTMLInputElement => drawn.container.querySelector('input') ?? (() => { throw new Error('No field is drawn.'); })();
  return {
    held,
    text: () => input().value,
    type: (text: string) => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input(), text);
        input().dispatchEvent(new Event('input', { bubbles: true }));
      });
    },
    reset: (value: FieldValue) => act(() => held.set(value)),
  };
}

describe('a field of a statblock', () => {
  it('shows what was read as it is printed, and holds what is typed so that it reads so', () => {
    const name = field('Shield\\* \\[old\\]');
    expect(name.text()).toBe('Shield* [old]');
    name.type('Shield* [new] *');
    expect([name.text(), name.held.value]).toEqual(['Shield* [new] *', 'Shield\\* \\[new\\] \\*']);
    name.reset('<b\\>');
    expect(name.text()).toBe('<b\\>');
  });

  it('keeps Markdown the user wrote in the note, and is edited as it is written there', () => {
    const text = field('**Bold** and \\[x\\]');
    expect(text.text()).toBe('**Bold** and \\[x\\]');
    text.type('**Bolder** and \\[x\\]');
    expect([text.text(), text.held.value]).toEqual(['**Bolder** and \\[x\\]', '**Bolder** and \\[x\\]']);
  });

  it('does so for each word of a list', () => {
    const list = field(['fire\\*', 'cold'], wordList);
    expect(list.text()).toBe('fire*, cold');
    list.type('fire*, [cold],');
    expect([list.text(), list.held.value]).toEqual(['fire*, [cold],', ['fire\\*', '\\[cold\\]']]);
  });
});
