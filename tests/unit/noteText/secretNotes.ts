/**
 * Notes as GMs write them, and as nobody should: what of each a player reads and what never reaches
 * one. `SECRET` stands in every part that is the GM's alone. Run against the text function, with
 * each line break a vault may hold and with blanks after every mark (`WRITTEN_ANEW`), and against the
 * messages a table sends (`online/gm/noteLinks.test.ts`).
 */
export interface SecretNote {
  readonly name: string;
  readonly text: string;
  /** Words a player must read. */
  readonly shown: readonly string[];
}

/** Every mark that ends a comment, a fence or a link, and the first of a comment. */
const MARKS = /%%|<!--|-->|\]\]|^[ >]*(?:```|~~~)`?(?=\n|$)/gm;

/** The same note as another editor saves it, or as a hand that leaves blanks behind writes it; what is shown of it changes alike. */
export const WRITTEN_ANEW: Readonly<Record<string, (text: string) => string>> = {
  'as it is': (text) => text,
  'with line breaks of Windows': (text) => text.replaceAll('\n', '\r\n'),
  'with a space after every mark': (text) => text.replace(MARKS, '$& '),
  'with a tab after every mark, and line breaks of Windows': (text) => text.replace(MARKS, '$&\t').replaceAll('\n', '\r\n'),
};

const note = (name: string, lines: readonly string[], ...shown: string[]): SecretNote => ({ name, text: lines.join('\n'), shown });

export const SECRET = 'SECRET';

export const SECRET_NOTES: readonly SecretNote[] = [
  // Comments
  note('a comment in a line', ['Fair %%SECRET%% words.'], 'Fair', 'words.'),
  note('a comment over paragraphs', ['Fair', '%%', 'SECRET', '', 'SECRET', '%%', 'words.'], 'Fair', 'words.'),
  note('a comment without an end', ['Fair', '', '%% SECRET', '', 'SECRET'], 'Fair'),
  note('a comment of HTML over paragraphs', ['Fair', '', '<!-- SECRET', '', 'SECRET -->', '', 'words.'], 'Fair', 'words.'),
  note('a comment around a heading', ['Fair', '%%', '# SECRET', 'SECRET', '%%', '# Lore', 'words.'], 'Fair', 'Lore', 'words.'),
  // One mark alone must not turn the comment after it inside out
  note('a mark alone in the properties', ['---', 'chance: 50%%', '---', 'Fair %%SECRET%% words.'], 'Fair', 'words.'),
  note('a mark alone in a line before', ['It costs 50%% of it.', '', '%% SECRET %%'], 'It costs 50'),
  note('a mark alone, then a comment over lines', ['It costs 50%% of it.', '', '%%', 'SECRET', '', 'SECRET', '%%'], 'It costs 50'),
  note('a mark alone, then a comment within a paragraph of two lines', ['50%% off', '', 'Fair %%SECRET', 'SECRET%% words.'], '50'),
  note('a mark in code', ['Use `%%` for comments.', '', '%% SECRET %%', '', 'words.'], 'Use'),
  note('a mark of HTML in code', ['Use `<!--` for comments. <!-- SECRET --> words.'], 'Use'),
  note('a mark in a block of code', ['```', '%%', '```', '%% SECRET %%', 'words.']),
  note('a mark alone in a quote', ['> 50%% off', '', 'Fair %%SECRET%% words.'], '50'),
  note('an unclosed comment in a quote', ['> %% SECRET', 'SECRET', '', 'Fair %% SECRET %%'], ),
  note('an unclosed comment in a list', ['- %% SECRET', '- Fair', '', 'Then %% SECRET %% words.']),
  note('code that spans lines before a comment', ['a `b', 'c` %%SECRET%% `d`'], 'a `b'),
  note('backticks that are escaped', ['a \\` %%SECRET%% \\` b'], 'a'),
  note('a block of HTML, which reads no code', ['<div>', '```', '%% SECRET %%', '</div>', '', 'words.']),
  note('a comment whose end mark stands in code', ['%%', 'SECRET `%%` words.']),
  note('a mark alone, then a comment within a paragraph after a blank line', ['50%% off', '', 'Fair %%SECRET', 'SECRET%% words.', '', 'Then.'], '50'),
  note('a comment in a quote that nothing ends, and words after it', ['> %% SECRET', '> SECRET', '', 'words.']),
  note('a mark alone, then one in a block of HTML that ends after it', ['50%% off', '', '<div>', '%% SECRET', '</div>', '', 'More SECRET', '%%'], '50'),
  note('a comment in a block of HTML without an end', ['<div>', '%% SECRET', 'SECRET', '</div>']),
  note('two comments of HTML in a block of it, neither with an end', ['<div>', '<!-- SECRET', '<!-- SECRET', '</div>']),
  note('a comment, then another on the line of its end mark', ['50%% off', '', '%%', 'a', '%% %%', 'SECRET', '%%', 'words.'], '50'),
  note('the name a block is linked by', ['Fair words. ^SECRET-heir', '', '- one', '^SECRET-list'], 'Fair words.', 'one'),
  note('footnotes no word refers to', ['Fair[^a] words.', '', '[^gm]: SECRET', 'SECRET', '', '    SECRET', '', '    SECRET', '', '[^a]: By the sea.', '', '%% see[^b] %%', '', '[^b]: SECRET', '- one', '', 'Then.'], 'Fair[^a] words.', '[^a]: By the sea.', 'Then.'),
  // What stands in code, in formulas, in a tag or in an address may be a mark or none
  ...['https://a.b/.%%.', 'https://a.b/(%%)', 'HTTP://a.b/:%%;', 'www.a.b/_%%_'].map((address) => note(`a comment between two addresses that hold a mark: ${address}`, [`Fair ${address} %% SECRET %% ${address}`], 'Fair')),
  note('a comment that holds an address', ['Fair %%see https://a.b/SECRET%% words.', '%% SECRET www.a.b %%', 'Then.'], 'Fair', 'words.', 'Then.'),
  note('what follows a comment in a footnote that a block of code cuts in two', ['Fair[^1].', '', '[^1]: Foot', '%%', '```', 'its code', '```', '%%', 'SECRET'], 'Fair', 'Foot'),
  note('a comment between two declarations that hold a mark', ['Fair <!A %% > %% SECRET %% <!A %% >'], 'Fair'),
  note('a comment without an end after a fence behind a tab', ['Fair', '\t```', 'visible', '%% SECRET'], 'Fair'),
  note('a comment of HTML without an end after a fence behind a tab', ['Fair', '\t```', 'visible', '<!-- SECRET'], 'Fair'),
  ...['text', 'ad-note', 'md', ''].map((language) => note(`a comment without an end after four blanks and a fence of ${language}`, ['Fair', `    \`\`\`${language}`, 'visible', '%% SECRET'], 'Fair')),
  note('a comment without an end after a fence in a quote in a list', ['Fair', '', '- > ```', '  > code', '', '%% SECRET'], 'Fair'),
  note('a comment of HTML without an end after a fence in a quote in a list', ['Fair', '', '1. > ```', '   > code', '', '<!-- SECRET'], 'Fair'),
  note('a comment after a mark in a formula', ['Fair', '', '$50%%$ %% SECRET %% words'], 'Fair'),
  note('a comment after a block of formulas nothing ends', ['Fair', '', '$$', '50%%', '', '%%', 'SECRET', '%% and %%', 'words'], 'Fair'),
  note('a comment after a mark that is escaped', ['Fair', '', '50\\%% %% SECRET %% words'], 'Fair'),
  note('a comment after two marks around nothing', ['Fair', '', '%% %% SECRET %%', '', '%%', '', '%%', 'SECRET'], 'Fair'),
  note('a comment after a mark in an element', ['Fair', '', 'x <u>%%</u>%% SECRET %% and %%'], 'Fair'),
  note('a comment after a mark in an element, another one within the two', ['Fair', '', 'x <u>%%</u><i>%% SECRET %% and %%'], 'Fair'),
  note('an element hidden from within a fence whose language is none', ['Fair', '', '```</b>', '<div hidden>`x`', '```', 'SECRET</div>'], 'Fair'),
  note('an element hidden from within a block a plugin reads', ['Fair', '', '```words', '<div hidden>`x`', '```', 'SECRET</div>'], 'Fair'),
  note('a comment after fences that end where others begin', ['Fair', '', '```', '```', '%%', '```', 'x', '```', '', '%%', 'SECRET'], 'Fair'),
  note('a comment after three marks in one', ['Fair', '', '50%%% %% SECRET %% words'], 'Fair'),
  note('two numbers with a mark too many around a comment', ['Fair', '', '50%% of %%SECRET%% and 20%%'], 'Fair'),
  note('a comment in a list item, and one its end leaves open', ['- Fair', '  %%', '  SECRET', '', 'On.', '', '%%', 'SECRET'], 'Fair'),
  note('a comment that a browser ends at once', ['Fair <!--> SECRET --> words'], 'Fair'),
  note('a comment of HTML around another', ['Fair <!-- a <!-- b --> SECRET --> words'], 'Fair'),
  note('comments as GMs write them', ['It is **old**, see [[Inn]] and `2d6`. %%SECRET [[SECRET]] `SECRET`%% So <!-- SECRET --> it stands.', '%% SECRET', 'SECRET %% More.', '', '%% SECRET', '', '- SECRET', '', '```statblock', 'SECRET', '```', 'SECRET %%', '', '> A quote', '> %%', '> SECRET', '>', '> SECRET', '> %%', '> goes on.', '', '- one %%SECRET%%', '  - two %%SECRET%% and %%SECRET%% three', '', '  %%', '  SECRET', '  %%', '', '| a | b |', '| - | - |', '| x %%SECRET%% | y |', '', 'End.'], '**old**', 'Inn', '`2d6`.', 'So', 'it stands.', 'More.', 'A quote', 'goes on.', 'one', 'two', 'and', 'three', '| x', '| y |', 'End.'),
  note('footnotes that nothing but code refers to, one in a quote, one behind a tab and one named twice', ['Fair `[^gm]`[^a] words.', '', '[^gm]: SECRET', '', '\tSECRET', '', '> [^two]: SECRET', '>', '>     SECRET', '', '[^a]: SECRET', '', '[^a]: By the sea.'], 'Fair', 'words.', 'By the sea.'),
  note('a comment after a mark in a heading, and a mark in code', ['Fair', '', '# H %%', 'x %% SECRET %% `%%`'], 'Fair'),
  note('a comment after a mark in a table, and a mark in code', ['Fair', '', '| a | b |', '| - | - |', '| x %% | y |', 'x %% SECRET %% `%%`'], 'Fair'),
  note('a comment after a mark in indented code, and a mark in code', ['Fair', '', '    a %%', 'x %% SECRET %% `%%`'], 'Fair'),
  note('a comment after a mark in a link\'s address, and a mark in code', ['Fair', '', '[a](f(1)%%) %% SECRET %% `%%`'], 'Fair'),
  note('a comment after a mark in an address set apart, and a mark in code', ['Fair', '', '[1]: http://x/%%', 'x %% SECRET %% `%%`'], 'Fair'),
  note('a footnote only the properties name', ['---', 'note: "[^gm]"', '---', 'Fair.', '', '[^gm]: SECRET'], 'Fair.'),
  note('a footnote named only where the note is in doubt', ['Fair.', '', '[^gm]: SECRET', '', '%% [^gm]'], 'Fair.'),
  note('of two footnotes by one name the first, the other where the note is in doubt', ['Fair[^a].', '', '[^a]: SECRET', '', '%% ', '[^a]: SECRET'], 'Fair[^a].'),
  // The name of a tag in code is a word, unless something else may have taken its backticks
  note('a tag named in code, and a comment after it', ['A `<canvas>` or a ``<template shadowrootmode="open">``.', '', '%% SECRET %%', '', 'words.'], 'A', 'or a', 'words.'),
  note('a tag after a backtick in a tag', ['Fair', '', '<b title="`"> ` `<canvas>` ` SECRET</canvas>'], 'Fair'),
  note('a tag between two spans of code', ['Fair', '', '`x`<canvas>`SECRET`</canvas>'], 'Fair'),
  note('a tag in code whose backticks begin a line before', ['Fair', '', 'a ` b', 'c `<canvas>` SECRET</canvas>'], 'Fair'),
  note('a tag in backticks in a block of HTML', ['Fair', '', '<div>', '`<canvas>` SECRET', '</canvas></div>'], 'Fair'),
  // Blocks plugins read
  note('fences whose ends stand in up to three blanks more or less', ['Fair', '', ' ```sql', 'SECRET', '```', '', '%% SECRET %%', '', '> ```tasks', '> SECRET', ' >   ```', '', '- ```tasks', '  SECRET', '     ```', '', 'On.', '', '   ~~~text', 'plain', ' ~~~', 'words.'], 'Fair', 'On.', 'plain', 'words.'),
  note('a comment without an end after a fence whose end stands in too far', ['Fair', '', '```text', 'a', '    ```', '%% SECRET'], 'Fair'),
  note('a comment without an end after a fence in a list, its end at the margin', ['- Fair', '', '  ```text', '  a', '```', '%% SECRET'], 'Fair'),
  note('a statblock on the line of a comment\'s end mark', ['%%', 'a', '%% ```statblock', 'hp: SECRET', '```', 'words.']),
  note('a statblock on the line of a browser comment\'s end mark', ['<!--', 'a', '--> ```statblock', 'hp: SECRET', '```', 'words.']),
  note('a statblock in a quote on the line of a comment\'s end mark', ['%%', 'a', '%% > ```statblock', '> hp: SECRET', '> ```', '', 'words.']),
  note('what a fence says after its language', ['```text SECRET/map.md', 'words.', '```'], 'words.'),
  note('a statblock', ['Fair', '```statblock', 'hp: SECRET', '```', 'words.'], 'Fair', 'words.'),
  note('a statblock with a line that only looks like its end', ['```statblock', '``` `foo`', 'hp: SECRET', '```', 'words.']),
  note('a statblock with a longer fence', ['````statblock', '```', 'SECRET', '````', 'words.']),
  note('a query between tildes', ['~~~dataview', 'LIST SECRET', '```', 'SECRET', '~~~', 'words.']),
  note('a statblock within a plain fence', ['Fair', '~~~', '', '- ```statblock', '  SECRET', '  ```', '', '~~~'], 'Fair'),
  note('a statblock without an end', ['Fair', '```statblock', 'SECRET', '', 'SECRET'], 'Fair'),
  note('a statblock in a callout', ['> [!info] Fair', '> ```statblock', '> SECRET', '> ```', '', 'words.'], 'Fair', 'words.'),
  note('a block in a callout within a callout, its blanks left out here and there', ['> > [!info] Fair', '>> ```tasks', '> >not SECRET', '>> SECRET', '> >```', '', 'words.'], 'Fair', 'words.'),
  note('a statblock in a list', ['- ```statblock', '  SECRET', '  ```', '- words.'], 'words.'),
  note('a fence in a quote within a statblock', ['```statblock', '> ```', 'SECRET', '```', 'words.']),
  note('a statblock after a mark alone', ['50%% off', '', '```statblock', 'hp: 9 %%', 'SECRET', '```'], '50'),
  note('a statblock right after a comment', ['%% SECRET %%```statblock', 'SECRET', '```', 'words.']),
  // Links and embeds of what players may not open
  note('links written out', ['See [[SECRET/Baron|the baron]] and [the inn](SECRET/Inn.md).'], 'the baron', 'the inn'),
  note('links with brackets in them', ['[the baron](GM/[SECRET]/Orlok.md), [a [b] c](SECRET/x.md) and [[GM/[SECRET]/boss|the boss]].'], 'the baron', 'a [b] c', 'the boss'),
  note('a link over two lines', ['[the', 'inn](', 'SECRET/Inn.md) words.'], 'words.'),
  note('a link around code', ['[`code`](SECRET/x.md) words.'], '`code`', 'words.'),
  note('a link around an image', ['[![alt](SECRET/a.png)](SECRET/b.md) words.'], 'words.'),
  note('a link within a link\'s words', ['[[SECRET/a|[the inn](SECRET/b.md)]] words.'], 'the inn', 'words.'),
  note('links that cannot be read', ['[the inn](SECRET/a<b.md) words.'], 'the inn', 'words.'),
  note('a comment within a link', ['[[GM/%%SECRET%%Orlok|the baron]] words.']),
  note('addresses set apart', ['See [the inn][1], [inn][] and [inn].', '', '[1]: SECRET/Inn.md', '[inn]: <SECRET/Inn of old.md> "SECRET"', '> [q]:', '> SECRET/q.md'], 'the inn', 'and inn.'),
  note('an address set apart with its title on the next line', ['See [the inn][1].', '', '- [1]: SECRET/Inn.md', '  "SECRET"'], 'the inn'),
  note('a link around a tag that holds a bracket', ['[the inn<span title="]">!</span>](SECRET/Inn.md) words.'], 'the inn', 'words.'),
  note('links without words whose address is escaped', ['[](SECRET%2FOrlok.md) and [](SECRET%20/Orlok.md)'], 'Orlok and Orlok'),
  note('embeds', ['![[SECRET/plan]] ![](SECRET/plan.md) ![map|40](SECRET/[x]/map.png) words.'], 'words.'),
  note('links in code', ['`[[SECRET/a|the a]]` and', '```', '[the b](SECRET/b.md) ![[SECRET.png]]', '```'], 'the a', 'the b'),
  note('a backtick in a link and one after it', ['See [[GM/SECRET`a/Orlok|baron]], [him](GM/SECRET`a/Orlok.md) and ![[GM/SECRET`a/Orlok]] `b`.'], 'See baron', 'him and'),
  note('a backtick in a tag and one after it', ['<a href="GM/SECRET/a`b.md">baron</a> and `c`'], 'baron and `c`'),
  note('a link in code after two backslashes', ['\\\\`[[SECRET/a|the a]]` words.'], 'the a', 'words.'),
  note('tags and addresses in code', ['`<a href="SECRET/a.md">the a</a>`', '', '```ad-note', '<img src="SECRET/x.png" alt="SECRET">', '[1]: SECRET/Orlok.md', '<style>SECRET</style>', 'words.', '```'], 'the a', 'words.'),
  note('images of the web around what is not for players', ['![See [[GM/SECRET/Orlok|baron]]](https://example.com/a.png) ![![x](GM/SECRET/boss.png)](https://example.com/a.png) words.'], 'words.'),
  note('a link within the words of a link', ['[[GM/SECRET/Orlok|the [[Open|baron]]]] words.'], 'the baron', 'words.'),
  note('a link within the words of a link that nothing ends', ['[[GM/SECRET Orlok|the [[Open|baron]] words.'], 'the baron', 'words.'),
  note('a link in angle brackets', ['[the inn](<SECRET/Inn of old.md>) and [him](<SECRET/Orlok (1).md> "SECRET") words.'], 'the inn and him words.'),
  note('addresses set apart in lists, with labels and titles over lines', ['See [the inn][1], [the', 'inn] and [him][3].', '', '1. [1]: GM/SECRET/Inn.md', '', '[the', 'inn]: GM/SECRET/Inn.md', '', '[3]: GM/SECRET/Inn.md', '"line', 'SECRET"', '', 'words.'], 'the inn', 'him', 'words.'),
  note('an address set apart that Markdown reads as words', ['[1]: GM/SECRET/My old Inn.md', '', 'words.'], 'words.'),
  note('a link by a label that names a place', ['See [the inn][GM/SECRET/Inn] words.'], 'the inn words.'),
  note('an address whose words no bracket opens', ['`[a` b](GM/SECRET/x.md) words.'], 'words.'),
  note('links in a table', ['| who | where |', '| --- | --- |', '| [[SECRET/a\\|the baron]] | [inn](SECRET/b.md) |'], 'the baron', 'inn'),
  // What HTML names, and addresses of this computer
  note('tags', ['<a href="SECRET/a.md">the inn</a> <img src="SECRET.png" alt="SECRET"> <span title="SECRET">words</span> <style>SECRET</style>'], 'the inn', 'words'),
  note('tags whose quotes or ends are missing', ['<a href="SECRET/a.md>the inn</a> words', '', '<div title="SECRET', '', 'words.'], 'the inn words', 'words.'),
  note('elements a page does not show, one of them around another of its kind', ['Fair. <span style="display: none">SECRET <span>SECRET</span> SECRET</span> words.'], 'Fair.'),
  note('an element that closes itself, which none does', ['Fair <div hidden/>SECRET</div> words.'], 'Fair'),
  note('a style that closes itself', ['Fair <style/>SECRET</style> words.'], 'Fair'),
  note('an element hidden by its style that closes itself', ['Fair <span style="display:none" />SECRET</span> words.'], 'Fair'),
  note('an end tag in quotes', ['Fair <div hidden><span title="</div>">SECRET</span></div> words.'], 'Fair'),
  note('an end tag in code', ['Fair <span hidden>`</span>` SECRET</span> words.'], 'Fair'),
  note('elements hidden in the title of a link nothing opens', ['x](<https://example.com/> "<style>SECRET</style>") and x](<https://example.com/> "<span hidden>SECRET</span>") words.'], 'words.'),
  note('a hidden element without an end', ['Fair <div hidden>SECRET', '', 'SECRET'], 'Fair'),
  note('a style whose words are written as marks', ['Fair <b style="display&#58;none">SECRET</b> words.'], 'Fair'),
  note('a hidden element around a comment', ['Fair <b hidden>SECRET %%SECRET</b>%% SECRET</b> words.'], 'Fair'),
  note('elements a page does not show', ['<span style="display: none">SECRET <i>SECRET</i> SECRET</span><b hidden>SECRET</b><video src="SECRET.mp4">SECRET</video><? SECRET ?> words.'], 'words.'),
  note('addresses of an app with blanks in them', ['<obsidian://open?vault=My SECRET Vault> words.'], 'words.'),
  note('addresses of an app', ['[open](obsidian://open?vault=SECRET) <file:///home/SECRET/x.md> words.'], 'open', 'words.'),
];
