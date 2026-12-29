/**
 * Notes put together from whole and torn marks in any order, for `noteText.test.ts`. The judge is
 * simple: every `SECRET` stands within marks this file put around it, so none may come out. A mark too
 * many (`LONE`) is always one that shows as such: two that look like a comment's own marks would make
 * one, for Obsidian and for the GM who reads the note there.
 */
type Random = () => number;

/** A generator of numbers from 0 to 1 that starts alike for the same seed. */
export function randomFrom(start: number): Random {
  let seed = start;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a comment or a hidden element holds. */
const INSIDE = ['SECRET', ' SECRET ', 'SECRET `SECRET` SECRET', '**SECRET**', ' SECRET [[SECRET]] ', 'SECRET\nSECRET', ' SECRET 50% ', 'SECRET [x](SECRET/y.md)', 'SECRET <i>SECRET</i>', ' - SECRET'];
/** What it holds over paragraphs. */
const LONG = ['SECRET', 'SECRET\n\nSECRET', '# SECRET\n\n- SECRET\n  - SECRET', '```statblock\nSECRET\n```\nSECRET', '```\nSECRET\n```', '> SECRET\n\nSECRET', '| SECRET | SECRET |\n| - | - |', '```\nSECRET', '<div>\nSECRET\n\nSECRET</div>'];
const LONE = ['50%%', '5%% ', '`%%`', '`<!--`', '$50%%$', '\\%%', '%%%', '<b title="%%">x</b>', '<b title="<!--">x</b>', '[x%%](y.md)', '[[a%%b]]', '\n```\na %% b\n```\n', '\t5%% ', '<div>%%</div>', '$$\n1%%\n$$', '-->', '`-->`', '%%%%', 'https://a.b/.%%. ', 'https://a.b/(%%) ', 'www.a.b/_%%_ ', '<https://a.b/%%>', '<!A %% >', '<?a %% ?>', '<![CDATA[ %% ]]>',
  '\n# H %%\n', '\n> # H %%\n> ', '\n\n    a %%\n', '\n| a | b |\n| - | - |\n| x %% | y |\n', ' | x %% | ', '\n- a %%\n- ', '\n-      a %%\n', '\n\n[^1]: First\n\n    %%\n', '\n[^1]: a %%\n', '\n<pre>\n\na %%\n</pre>\n', '\n~~~\na\n\n%%\nb\n~~~\n', 'words `\n2. x %% ` ', 'words `\n- \nx %% ` ', 'words <b title="\n    - x %% ">', '\n- [`] x %% ` ', 'words `\n    ~~~~\n    x\n    ~~~~\ny %% ` ', 'words `\n# x\ny ` '];
const WORDS = [
  'words ', 'words', ' ', '\n', '\n\n', '\n\n', '\n- ', '\n  - ', '\n1. ', '\n> ', '\n>> ', '\n\n- > ', '\n    ', '\n\t', '\n# ', '\n---\n', '\n| a | b |\n| - | - |\n| ', ' | ', '`', '``', '```', '\n```\n', '\n```text\n', '\n~~~\n', '\n  ```\n', '\n\t```\n', '\n    ```md\n', '\n> ```\n', '\n- ```\n', '\n````\n', '\n ```\n', '\n   ```\n', '\n> ```\n', '\n>   ```\n', '\n  - ```\n',
  '`x`', '`<canvas>`', '``<b hidden>``', '[', ']', '](', ')', '[[', ']]', '[x](y.md)', '[[Inn|the inn]]', '$', '$$', '\n$$\n', '\\', '<', '>', '<b>', '</b>', '<div>', '</div>', '\n<div>\n', '\n</div>\n', '</span>', '<span>', '<br>', '<b title="', '"', "'", '<https://a.b/c>', 'x](<https://a.b/> "t")', '[^1]', '\n[^1]: ', '&', '**', '*', '5% ', '\r\n',
];

const pick = (random: Random, from: readonly string[]): string => from[Math.floor(random() * from.length)] ?? '';

/** Something of the GM's between its marks. */
function secretPart(random: Random): string {
  const [inside, long] = [pick(random, INSIDE), pick(random, LONG)];
  switch (Math.floor(random() * 18)) {
    case 0: case 1: case 2: return `%%${inside}%%`;
    case 3: return `<!--${inside}-->`;
    case 4: return `\n%%\n${long}\n%%\n`;
    case 5: return `\n\n%% ${long} %%\n\n`;
    case 6: return `\n\n<!--\n${long}\n-->\n\n`;
    case 7: return `<span hidden>${inside}</span>`;
    case 8: return `<b style="display: none">${inside}</b>`;
    case 9: return `<style>${inside}</style>`;
    case 10: return `<div hidden>${long}</div>`;
    case 11: return '\n```statblock\nSECRET\n\nSECRET\n```\n';
    case 12: return '\n> ```dataview\n> SECRET\n> ```\n';
    case 13: return `\n\n%% ${inside}\n\n${inside} %%\n\n`;
    case 14: return `\n| words ${`%%${inside}%%`.replaceAll('\n', ' ')} | b |\n| - | - |\n| x | %% SECRET %% |\n`;
    case 15: return `\n\n[^1]: First\n\n    %%\n    SECRET\n    %%\n    words[^1]\n\n`;
    case 16: return `\n# H %%${inside}%%\n`;
    default: return '\n- ```tasks\n  SECRET\n  ```\n';
  }
}

/** A note of such parts; every third one ends in a comment, an element or a block that nothing closes. */
export function tornNote(random: Random): string {
  let text = '';
  for (let parts = 2 + Math.floor(random() * 9); parts > 0; parts -= 1) {
    const kind = random();
    text += kind < 0.3 ? secretPart(random) : kind < 0.42 ? pick(random, LONE) : pick(random, WORDS);
  }
  return random() < 0.67 ? text : text + pick(random, ['\n\n%% SECRET\n\nSECRET', '\n\n%%\nSECRET', '\n\n<!-- SECRET\n\nSECRET', '<div hidden>SECRET\n\nSECRET', '\n```statblock\nSECRET\n\nSECRET']);
}
