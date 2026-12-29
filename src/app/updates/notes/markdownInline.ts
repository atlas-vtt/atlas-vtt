/**
 * The marks inside a line of release notes: bold, italic, code, links to `https:` only. Everything else stays text.
 * What closes a mark is found once for the whole text, so a note full of marks that never close reads in linear time.
 */

export type Inline =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'strong' | 'em'; readonly children: readonly Inline[] }
  | { readonly kind: 'link'; readonly href: string; readonly children: readonly Inline[] };

const MAX_DEPTH = 6;
// The next mark that may start something: an escape, a code span, a picture or link, an autolink, emphasis.
const MARK = /\\[\\`*_[\]()!<>#-]|`+|!\[|\[|<https:\/\/[^\s<>]+>|https:\/\/[^\s<>]*[^\s<>.,;:!?'")\]]|\*\*|__|\*|_/g;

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

/** By the index of each `[`, the index of the `]` that closes it. */
function closingBrackets(text: string): ReadonlyMap<number, number> {
  const closing = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === '[') open.push(i);
    else if (text[i] === ']' && open.length > 0) closing.set(open.pop()!, i);
  }
  return closing;
}

const EMPHASIS = ['**', '__', '*', '_'] as const;
type Emphasis = typeof EMPHASIS[number];
const isEmphasis = (mark: string): mark is Emphasis => (EMPHASIS as readonly string[]).includes(mark);

/** Where `mark` may close, in order: never after a space, and `_` only at a word's edge, so snake_case stays text. */
function closersOf(text: string, mark: Emphasis): number[] {
  const closers: number[] = [];
  for (let at = text.indexOf(mark, 1); at >= 0; at = text.indexOf(mark, at + 1)) {
    const lone = mark.length === 2 || text[at + 1] !== mark;
    if (lone && !/\s/.test(text[at - 1]!) && !(mark.startsWith('_') && /\w/.test(text[at + mark.length] ?? ''))) closers.push(at);
  }
  return closers;
}

/** What closes the marks of one text, each found on its first use. */
class Closings {
  private brackets: ReadonlyMap<number, number> | null = null;
  private readonly emphasis = new Map<Emphasis, { readonly at: number[]; next: number }>();

  constructor(private readonly text: string) {}

  bracket(open: number): number | null {
    this.brackets ??= closingBrackets(this.text);
    return this.brackets.get(open) ?? null;
  }

  /** The first place at or after `from` where `mark` closes. `from` only rises over a text, so none is looked at twice. */
  mark(mark: Emphasis, from: number): number | null {
    let closers = this.emphasis.get(mark);
    if (!closers) this.emphasis.set(mark, closers = { at: closersOf(this.text, mark), next: 0 });
    while (closers.next < closers.at.length && closers.at[closers.next]! < from) closers.next += 1;
    return closers.at[closers.next] ?? null;
  }
}

/** `[words](url)` whose `[` stands at `open`; its words, the URL and where it ends, or null. */
function linkAt(text: string, open: number, closings: Closings): { words: string; url: string; end: number } | null {
  const close = closings.bracket(open);
  if (close === null || text[close + 1] !== '(') return null;
  const end = text.indexOf(')', close + 2);
  if (end < 0) return null;
  return { words: text.slice(open + 1, close), url: text.slice(close + 2, end).trim().split(/\s+/)[0] ?? '', end: end + 1 };
}

function emphasisAt(text: string, start: number, mark: Emphasis, closings: Closings): { inner: string; end: number } | null {
  if (mark.startsWith('_') && /\w/.test(text[start - 1] ?? '')) return null;
  if (/\s/.test(text[start + mark.length] ?? ' ')) return null;
  const close = closings.mark(mark, start + mark.length + 1);
  return close === null ? null : { inner: text.slice(start + mark.length, close), end: close + mark.length };
}

export function parseInline(text: string, depth = 0): Inline[] {
  if (depth >= MAX_DEPTH) return text === '' ? [] : [{ kind: 'text', text }];
  const out: Inline[] = [];
  const closings = new Closings(text);
  let at = 0;
  while (at < text.length) {
    MARK.lastIndex = at;
    const found = MARK.exec(text);
    pushText(out, text.slice(at, found?.index));
    if (!found) break;
    const start = found.index;
    const mark = found[0];
    at = start + mark.length;
    if (mark.startsWith('\\')) {
      pushText(out, mark.slice(1));
    } else if (mark.startsWith('`')) {
      const close = text.indexOf(mark, at);
      if (close < 0) pushText(out, mark);
      else {
        out.push({ kind: 'code', text: text.slice(at, close).trim() });
        at = close + mark.length;
      }
    } else if (mark === '![' || mark === '[') {
      const link = linkAt(text, at - 1, closings);
      if (!link) {
        pushText(out, mark);
        continue;
      }
      const href = mark === '[' ? safeHref(link.url) : null;
      if (mark === '![') pushText(out, link.words);
      else if (href) out.push({ kind: 'link', href, children: parseInline(link.words, depth + 1) });
      else append(out, parseInline(link.words, depth + 1));
      at = link.end;
    } else if (isEmphasis(mark)) {
      const emphasis = emphasisAt(text, start, mark, closings);
      if (!emphasis) pushText(out, mark);
      else {
        out.push({ kind: mark.length === 2 ? 'strong' : 'em', children: parseInline(emphasis.inner, depth + 1) });
        at = emphasis.end;
      }
    } else {
      const raw = mark.startsWith('<') ? mark.slice(1, -1) : mark;
      const href = safeHref(raw);
      if (href) out.push({ kind: 'link', href, children: [{ kind: 'text', text: raw }] });
      else pushText(out, mark);
    }
  }
  return out;
}
