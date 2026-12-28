import { parseInline, type Inline } from './markdownInline';

/**
 * The few parts of Markdown release notes Atlas shows: headings, paragraphs, bullets (nested too), bold, italic, code
 * and links to `https:` only. Everything else stays text: HTML is never parsed, a picture shows its alt text, a link
 * anywhere but `https:` shows its words. Pure; `NoteMarkdown` draws it with React elements, never HTML strings.
 */

export type Block =
  | { readonly kind: 'heading' | 'paragraph'; readonly children: readonly Inline[] }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly (readonly Block[])[] };

const MAX_DEPTH = 6;
const BULLET = /^( *)(?:[-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const HEADING = /^ {0,3}#{1,6} +(\S.*)$/;
const CLOSING_HASHES = / #+$/;
const FENCE = /^ {0,3}(```|~~~)/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^(?: {0,3}> ?)+/;

/** A list item being read: its own lines, and how deep its text stands. */
interface OpenItem { readonly lines: string[]; readonly indent: number }

function itemBlocks(lines: readonly string[], depth: number): Block[] {
  return depth < MAX_DEPTH ? parseBlocks(lines.join('\n'), depth + 1) : [{ kind: 'paragraph', children: [{ kind: 'text', text: lines.join(' ') }] }];
}

/** Reads a run of bullets that starts at `lines[start]`; returns the list and the first line after it. */
function readList(lines: readonly string[], start: number, depth: number): { block: Block; next: number } {
  const indent = BULLET.exec(lines[start]!)![1]!.length;
  const items: OpenItem[] = [];
  let i = start;
  for (; i < lines.length; i += 1) {
    const line = lines[i]!;
    const bullet = BULLET.exec(line);
    const lead = line.length - line.trimStart().length;
    if (bullet && bullet[1]!.length <= indent + 1 && bullet[1]!.length >= indent - 1) {
      items.push({ lines: [bullet[2]!], indent: indent + 2 });
      continue;
    }
    if (line.trim() === '') {
      // The whole run of blank lines at once: what follows it says whether the list goes on.
      let next = i + 1;
      while (next < lines.length && lines[next]!.trim() === '') next += 1;
      const following = lines[next];
      if (following === undefined || (following.length - following.trimStart().length <= indent && !BULLET.test(following))) break;
      items.at(-1)?.lines.push('');
      i = next - 1;
      continue;
    }
    if (lead > indent) items.at(-1)!.lines.push(line.slice(Math.min(lead, indent + 2)));
    else if (!bullet && lines[i - 1]?.trim() !== '') items.at(-1)!.lines.push(line.trim());
    else break;
  }
  return { block: { kind: 'list', items: items.map((item) => itemBlocks(item.lines, depth)) }, next: i };
}

/** The lines without the marks of a quote, so what it quotes (a list too) reads as anything else; code keeps its own. */
function unquoted(lines: readonly string[]): string[] {
  let fence: string | null = null;
  return lines.map((line) => {
    if (fence !== null) {
      if (line.trimStart().startsWith(fence)) fence = null;
      return line;
    }
    fence = FENCE.exec(line)?.[1] ?? null;
    return fence === null ? line.replace(QUOTE, '') : line;
  });
}

export function parseBlocks(markdown: string, depth = 0): Block[] {
  const lines = unquoted(markdown.replace(/\t/g, '  ').split(/\r?\n/));
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const endParagraph = (): void => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', children: parseInline(paragraph.join(' '), depth) });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.trim() === '' || RULE.test(line)) {
      endParagraph();
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      endParagraph();
      let end = i + 1;
      while (end < lines.length && !lines[end]!.trimStart().startsWith(fence[1]!)) end += 1;
      blocks.push({ kind: 'code', text: lines.slice(i + 1, end).join('\n') });
      i = end;
      continue;
    }
    const heading = HEADING.exec(line.trimEnd());
    if (heading) {
      endParagraph();
      blocks.push({ kind: 'heading', children: parseInline(heading[1]!.replace(CLOSING_HASHES, ''), depth) });
      continue;
    }
    if (BULLET.test(line) && (paragraph.length === 0 || /^ *[-*+] /.test(line))) {
      endParagraph();
      const { block, next } = readList(lines, i, depth);
      blocks.push(block);
      i = next - 1;
      continue;
    }
    paragraph.push(line.trim());
  }
  endParagraph();
  return blocks;
}
