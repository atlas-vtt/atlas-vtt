/**
 * The few parts of Markdown release notes Atlas shows: headings, paragraphs, bullets (nested too), bold, italic, code
 * and links to `https:` only. Everything else stays text: HTML is never parsed, a picture shows its alt text, a link
 * anywhere but `https:` shows its words. Pure; `NoteMarkdown` draws it with React elements, never HTML strings.
 */

export type Inline =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'strong' | 'em'; readonly children: readonly Inline[] }
  | { readonly kind: 'link'; readonly href: string; readonly children: readonly Inline[] };

export type Block =
  | { readonly kind: 'heading' | 'paragraph'; readonly children: readonly Inline[] }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly (readonly Block[])[] };

const MAX_DEPTH = 6;
const BULLET = /^( *)(?:[-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/;
const FENCE = /^ {0,3}(```|~~~)/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
// The next mark that may start something: an escape, a code span, a picture or link, an autolink, emphasis.
const MARK = /\\[\\`*_[\]()!<>#-]|`+|!\[|\[|<https:\/\/[^\s<>]+>|https:\/\/[^\s<>]*[^\s<>.,;:!?'")\]]|\*\*|__|\*|_/;

/** The URL a link may open: `https:` only, in its normalised form; null for anything else. */
export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function pushText(into: Inline[], text: string): void {
  if (text === '') return;
  const last = into.at(-1);
  if (last?.kind === 'text') into[into.length - 1] = { kind: 'text', text: last.text + text };
  else into.push({ kind: 'text', text });
}

function append(into: Inline[], parts: readonly Inline[]): void {
  for (const part of parts) {
    if (part.kind === 'text') pushText(into, part.text);
    else into.push(part);
  }
}

/** The index of the `]` closing a bracket opened before `from`, or -1. */
function closingBracket(text: string, from: number): number {
  let depth = 1;
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === '[') depth += 1;
    else if (text[i] === ']' && --depth === 0) return i;
  }
  return -1;
}

/** `[words](url)` or `![alt](url)` at `start`; its words, the URL and where it ends, or null. */
function linkAt(text: string, start: number, picture: boolean): { words: string; url: string; end: number } | null {
  const open = start + (picture ? 2 : 1);
  const close = closingBracket(text, open);
  if (close < 0 || text[close + 1] !== '(') return null;
  const end = text.indexOf(')', close + 2);
  if (end < 0) return null;
  return { words: text.slice(open, close), url: text.slice(close + 2, end).trim().split(/\s+/)[0] ?? '', end: end + 1 };
}

function emphasisAt(text: string, start: number, mark: string): { inner: string; end: number } | null {
  // `_` only at a word's edge, so snake_case stays text.
  if (mark.startsWith('_') && /\w/.test(text[start - 1] ?? '')) return null;
  if (/\s/.test(text[start + mark.length] ?? ' ')) return null;
  let search = start + mark.length + 1;
  while (search <= text.length) {
    const close = text.indexOf(mark, search);
    if (close < 0) return null;
    const after = text[close + mark.length] ?? '';
    const lone = mark.length === 2 || text[close + 1] !== mark;
    if (!/\s/.test(text[close - 1] ?? '') && lone && !(mark.startsWith('_') && /\w/.test(after))) {
      return { inner: text.slice(start + mark.length, close), end: close + mark.length };
    }
    search = close + 1;
  }
  return null;
}

export function parseInline(text: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let rest = text;
  while (rest !== '') {
    const found = depth < MAX_DEPTH ? MARK.exec(rest) : null;
    if (!found) {
      pushText(out, rest);
      break;
    }
    const at = found.index;
    const mark = found[0];
    pushText(out, rest.slice(0, at));
    let consumed = mark.length;
    if (mark.startsWith('\\')) {
      pushText(out, mark.slice(1));
    } else if (mark.startsWith('`')) {
      const close = rest.indexOf(mark, at + mark.length);
      if (close < 0) pushText(out, mark);
      else {
        out.push({ kind: 'code', text: rest.slice(at + mark.length, close).trim() });
        consumed = close + mark.length - at;
      }
    } else if (mark === '![' || mark === '[') {
      const link = linkAt(rest, at, mark === '![');
      if (!link) pushText(out, mark);
      else {
        const href = mark === '[' ? safeHref(link.url) : null;
        if (mark === '![') pushText(out, link.words);
        else if (href) out.push({ kind: 'link', href, children: parseInline(link.words, depth + 1) });
        else append(out, parseInline(link.words, depth + 1));
        consumed = link.end - at;
      }
    } else if (mark.startsWith('https://') || mark.startsWith('<https://')) {
      const raw = mark.startsWith('<') ? mark.slice(1, -1) : mark;
      const href = safeHref(raw);
      if (href) out.push({ kind: 'link', href, children: [{ kind: 'text', text: raw }] });
      else pushText(out, mark);
    } else {
      const emphasis = emphasisAt(rest, at, mark);
      if (!emphasis) pushText(out, mark);
      else {
        out.push({ kind: mark.length === 2 ? 'strong' : 'em', children: parseInline(emphasis.inner, depth + 1) });
        consumed = emphasis.end - at;
      }
    }
    rest = rest.slice(at + consumed);
  }
  return out;
}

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
      const following = lines.slice(i + 1).find((each) => each.trim() !== '');
      if (following === undefined || following.length - following.trimStart().length <= indent && !BULLET.test(following)) break;
      items.at(-1)?.lines.push('');
      continue;
    }
    if (lead > indent) items.at(-1)!.lines.push(line.slice(Math.min(lead, indent + 2)));
    else if (!bullet && lines[i - 1]?.trim() !== '') items.at(-1)!.lines.push(line.trim());
    else break;
  }
  return { block: { kind: 'list', items: items.map((item) => itemBlocks(item.lines, depth)) }, next: i };
}

export function parseBlocks(markdown: string, depth = 0): Block[] {
  const lines = markdown.replace(/\t/g, '  ').split(/\r?\n/);
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const endParagraph = (): void => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', children: parseInline(paragraph.join(' '), depth) });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!.replace(QUOTE, '');
    if (line.trim() === '' || RULE.test(line)) {
      endParagraph();
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      endParagraph();
      const close = lines.findIndex((each, at) => at > i && each.trimStart().startsWith(fence[1]!));
      const end = close < 0 ? lines.length : close;
      blocks.push({ kind: 'code', text: lines.slice(i + 1, end).join('\n') });
      i = end;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      endParagraph();
      blocks.push({ kind: 'heading', children: parseInline(heading[2]!, depth) });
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
