/**
 * Texts put together from whole and torn comment marks in any order, for `gmComments.test.ts`. The judge is
 * simple: every `SECRET` stands within marks this file put around it, so none may come out. A mark too
 * many (`LONE`) stands where Obsidian may read it as words or as a comment's.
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
const LONE = ['50%%', '5%% ', '`%%`', '`<!--`', '$50%%$', '\\%%', '%%%', '<b title="%%">x</b>', '<b title="<!--">x</b>', '[x%%](y.md)', '[[a%%b]]', '\n```\na %% b\n```\n', '\t5%% ', '<div>%%</div>', '$$\n1%%\n$$', '-->', '`-->`', '%%%%',
  'https://a.b/.%%. ', 'https://a.b/(%%) ', 'www.a.b/_%%_ ', '<https://a.b/%%>', 'mailto:a.%%.@b.c ', '<!A %% >', '<?a %% ?>', '<![CDATA[ %% ]]>', '\n\n%% b\n\n', '\n\nb %%\n\n'];
const WORDS = [
  'words ', 'words', ' ', '\n', '\n\n', '\n\n', '\n- ', '\n  - ', '\n1. ', '\n> ', '\n>> ', '\n\n- > ', '\n    ', '\n\t', '\n# ', '\n---\n', '\n| a | b |\n| - | - |\n| ', ' | ', '`', '``', '```', '\n```\n', '\n```text\n', '\n~~~\n', '\n  ```\n', '\n\t```\n', '\n    ```md\n', '\n> ```\n', '\n- ```\n', '\n````\n', '\n ```\n', '\n   ```\n', '\n> ```\n', '\n>   ```\n', '\n  - ```\n',
  '`x`', '`<canvas>`', '``<b hidden>``', '[', ']', '](', ')', '[[', ']]', '[x](y.md)', '[[Inn|the inn]]', '$', '$$', '\n$$\n', '\\', '<', '>', '<b>', '</b>', '<div>', '</div>', '\n<div>\n', '\n</div>\n', '</span>', '<span>', '<br>', '<b title="', '"', "'", '<https://a.b/c>', 'x](<https://a.b/> "t")', '[^1]', '\n[^1]: ', '&', '**', '*', '5% ', '\r\n',
];

const pick = (random: Random, from: readonly string[]): string => from[Math.floor(random() * from.length)] ?? '';

/** Something of the GM's between its marks. */
function secretPart(random: Random): string {
  const [inside, long] = [pick(random, INSIDE), pick(random, LONG)];
  switch (Math.floor(random() * 8)) {
    case 0: case 1: case 2: return `%%${inside}%%`;
    case 3: return `<!--${inside}-->`;
    case 4: return `\n%%\n${long}\n%%\n`;
    case 5: return `\n\n%% ${long} %%\n\n`;
    case 6: return `\n\n<!--\n${long}\n-->\n\n`;
    default: return `\n\n%% ${inside}\n\n${inside} %%\n\n`;
  }
}

/** A text of such parts; every third one ends in a comment that nothing closes. */
export function tornText(random: Random): string {
  let text = '';
  for (let parts = 2 + Math.floor(random() * 9); parts > 0; parts -= 1) {
    const kind = random();
    text += kind < 0.3 ? secretPart(random) : kind < 0.42 ? pick(random, LONE) : pick(random, WORDS);
  }
  return random() < 0.67 ? text : text + pick(random, ['\n\n%% SECRET\n\nSECRET', '\n\n%%\nSECRET', '\n\n<!-- SECRET\n\nSECRET']);
}
