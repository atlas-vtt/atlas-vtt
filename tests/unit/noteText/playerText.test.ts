import { describe, expect, it, vi } from 'vitest';
import { plainText, playerText } from '../../../src/app/services/noteText/playerText';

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

  it('writes no tag, only the words between them, a break where one stands and a checkbox as a mark of its own', () => {
    expect(read('<b class="x">bold</b> <INPUT disabled type=checkbox CHECKED/> <input type="checkbox" id="checked">').text).toBe('bold <input type="checkbox" checked> <input type="checkbox">');
    expect(read('Roses<br>Violets\n- one<br/>two\n<p>a</p><p>b</p>').text).toBe('Roses\nViolets\n- one two\n a  b');
  });

  it('opens a link whose address stands in angle brackets, and one with brackets in its address', () => {
    expect(playerText('[a](<Party/My (old) inn.md>) [b](Party/Inn%20(1).md) [[Party/Inn (1)|c]]', { note: (target) => (target.startsWith('Party/') ? { path: target, heading: null } : null), image: () => false }, 0)).toMatchObject({
      text: '[[#1|a]] [[#2|b]] [[#2|c]]', links: new Map([['#1', { path: 'Party/My (old) inn', heading: null }], ['#2', { path: 'Party/Inn (1)', heading: null }]]),
    });
  });

  it('writes a file linked by its own name without its ending, and keeps the line it stands in', () => {
    expect(read('Handout: [map.png](map.png), [[Rules/v1.25.md]] and [Rules/Rest](Rules/Rest.md)').text).toBe('Handout: map, v1.25 and Rest');
  });

  it('keeps the words around an address that belongs to no link, and leaves out no line for it', () => {
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(read('Go `in]`](GM/Old Inn.md) now. See the old [map]: GM/Maps/Old.md').text).toBe('Go `in]`] now. See the old');
    expect(read('Go in](GM/Old/Inn.md) now, \\[x\\](two) and \\[x\\](GM/Old/x.md).').text).toBe('Go in] now, \\[x\\](two) and \\[x\\].');
    expect(told).not.toHaveBeenCalled();
  });

  it('keeps an address of the web in angle brackets as words', () => {
    expect(read('See <https://example.com/a?b=c> or <mail@example.com>, not <obsidian://open?vault=x>.').text).toBe('See https://example.com/a?b=c or mail@example.com, not .');
  });

  it('leaves words in brackets, dice and comparisons as they are', () => {
    const text = 'Roll [1d6][fire] on x[2] (half), f(x) and a [sic] (yes). 5 < 6 > 4, 2 <3 and [Mira]: come in, both of you.';
    expect(read(text).text).toBe(text);
  });

  it('reads a title without its comments, its links as words', () => {
    expect(plainText('The [[NPCs/Orlok|baron]] %%is dead%%', 'Note')).toBe('The baron');
  });
});
