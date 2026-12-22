import { describe, expect, it } from 'vitest';
import { playerLine, playerText } from '../../../src/app/services/noteText/playerText';

const place = { path: 'X.md', heading: null };
const read = (text: string, most = 64): ReturnType<typeof playerText<typeof place>> => playerText(text, {
  note: (target) => (target === 'X' || target === 'dir/X' ? place : null),
  image: (target) => /^gm\/.*\.png$/.test(target),
}, most);

describe('a text rewritten for a player', () => {
  it('marks links of both kinds and embedded notes, one mark a note, and leaves out an embed it may not show', () => {
    const { text, links } = read('[[X]] [[dir/X|x]] [ex](dir/X.md) ![[X]] ![](X.md) ![[Secret plans]] [web](https://a.b/c)');
    expect(text).toBe('[[#1|X]] [[#1|x]] [[#1|ex]] ![[#1]] ![[#1]]  [web](https://a.b/c)');
    expect([...links]).toEqual([['#1', place]]);
  });

  it('writes a link that opens nothing the same whether its note exists or not: as its words', () => {
    expect(read('[[secret/dir/Y#Rage]], [[Y|the *Y*]] and [y](secret/Y.md)').text).toBe('Y > Rage, the *Y* and y');
  });

  it('gives images names that say nothing of the vault, one for each size, and none past the most a text shows', () => {
    const { text, images } = read('![[gm/traitor.png|300]] ![the traitor|40x20](gm/traitor.png) ![[gm/traitor.png|300]] ![[gm/b.png]] ![[gone.png]]', 2);
    expect(text).toBe('![[image-1|300]] ![[image-2|40x20]] ![[image-1|300]]');
    expect([...images]).toEqual([['image-1', 'gm/traitor.png'], ['image-2', 'gm/traitor.png']]);
  });

  it('opens no link in code, and one whose words are code', () => {
    expect(read('`[[X]]` and [`x`](X.md)\n```\n[[X|open]]\n```').text).toBe('`X` and [[#1|`x`]]\n```\nopen\n```');
  });

  it('keeps an image that a link stands around where the link opens nothing', () => {
    expect(read('[![](gm/a.png)](Y.md)').text).toBe('![[image-1]]');
  });

  it('keeps of a tag its name, and of a checkbox what makes it one', () => {
    expect(read('<b class="x">bold</b> <INPUT disabled type=checkbox CHECKED/> <input type="checkbox" id="checked">').text).toBe('<b>bold</b> <input type="checkbox" checked> <input type="checkbox">');
  });

  it('reads a title without its comments, its links as words', () => {
    expect(playerLine('The [[NPCs/Orlok|baron]] %%is dead%%')).toBe('The baron');
  });
});
