import type { Fences } from './fences';
import { isBlank, type NoteLine } from './noteLines';
import { isPlainWords } from './plainWords';

/** What a line can hold for certain: a comment within it, and the beginning of one that goes on to a line of its own. */
interface Place {
  readonly within: boolean;
  readonly begins: boolean;
}

const NONE: Place = { within: false, begins: false };

/** A line of a list: its blanks, one mark, no more blanks than a mark takes, and the box of a task. */
const ITEM = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?: {1,4}|\t)(?:\[[^[\]]\] )?(?![ \t])/;
const HEADING = /^#{1,6}(?:\s|$)/;
const FOOTNOTE = /^\[\^[^\]\s]+\]:/;
const HTML = /^<(?!!--)[a-z!?/]/i;
/** The line under a table's head. */
const TABLE = /^(?=.*\|)(?=.*-)[\s|:-]+$/;
/** The marks that part a line into words outside and inside comments. */
const PARTS = /%%|<!--|-->/;

/** How wide blanks and marks are, a tab reaching to the next fourth column. */
const widthOf = (marks: string): number => [...marks].reduce((width, mark) => (mark === '\t' ? width + 4 - width % 4 : width + 1), 0);

/**
 * Tells of each line, read one after the other, whether every reader (reading view, the editor, a browser) takes a
 * comment there for one. Only what is named here counts, and everything before a place must be as plain, back to where
 * what could reach into it ends: the paragraph for code and links, a blank line for a table, a quote, a footnote or a
 * block of HTML.
 */
export class CommentPlaces {
  /** How far the words of each list item around the last line stand in. */
  private items: number[] = [];
  private afterBlank = true;
  /** Whether the lines since the last blank one hold nothing but paragraphs and lists. */
  private isPlainGroup = true;
  /** Whether they hold no list either, and no line that stands in. */
  private isAtEdge = true;
  private isPlainParagraph = true;
  /** Whether a line since the last blank one may have begun a block of HTML. */
  private isHtml = false;
  /** Whether a fence began in what may be a block of HTML, where it is none: from there on nobody tells what is code. */
  private isLost = false;
  private readonly fenced = new Set<number>();

  constructor(private readonly text: string, private readonly lines: readonly NoteLine[], { all }: Fences) {
    for (const { first, last } of all) for (let index = first; index <= last; index += 1) this.fenced.add(index);
  }

  isFenced(index: number): boolean {
    return this.fenced.has(index);
  }

  /** What line `index` can hold; each line is asked for once, in order, but those a comment goes over (`endBlock`). */
  read(index: number): Place {
    const line = this.lines[index];
    if (line === undefined) return NONE;
    if (this.isFenced(index)) this.isLost ||= this.isHtml;
    if (isBlank(line) || this.isFenced(index)) {
      this.endBlock();
      return NONE;
    }
    if (this.isLost) return NONE;
    const written = this.text.slice(line.from, line.to);
    const words = this.text.slice(line.at, line.to);
    const item = ITEM.exec(written);
    const standsIn = widthOf(/^[ \t]*/.exec(written)?.[0] ?? '');
    const isIndentPlain = this.isIndentPlain(standsIn, item);
    this.isHtml ||= HTML.test(words);
    const isOther = this.isHtml || line.quotes > 0 || line.nested || (line.item && item === null) || FOOTNOTE.test(words) || TABLE.test(words);
    this.isPlainGroup &&= !isOther;
    if (item !== null) this.isPlainParagraph = true;
    const next = this.lines[index + 1];
    const isTableHead = next !== undefined && TABLE.test(this.text.slice(next.at, next.to));
    const begins = this.isPlainGroup && this.isAtEdge && this.isPlainParagraph && standsIn === 0 && item === null;
    const parts = (item === null ? words : written.slice(item[0].length)).split(PARTS);
    const isPlain = parts.every((part, at) => isPlainWords(part, at === parts.length - 1));
    const isHeading = HEADING.test(words);
    const within = isIndentPlain && this.isPlainGroup && this.isPlainParagraph && isPlain && !isHeading && !isTableHead;
    this.isPlainParagraph = isHeading || (this.isPlainParagraph && isPlain);
    this.isAtEdge &&= standsIn === 0 && item === null;
    this.afterBlank = false;
    return { within, begins };
  }

  /** What stood here ends: a blank line, a fence, or the line a comment ends with. */
  endBlock(): void {
    this.afterBlank = true;
    this.isPlainGroup = true;
    this.isHtml = false;
    this.isAtEdge = true;
    this.isPlainParagraph = true;
  }

  /** Whether a line that stands in that far is a paragraph's or a list's, never indented code. */
  private isIndentPlain(standsIn: number, item: RegExpExecArray | null): boolean {
    // A line of words right under others goes on with them, wherever it stands
    if (item !== null || this.afterBlank) this.items = this.items.filter((column) => column <= standsIn);
    const isPlain = standsIn - (this.items.at(-1) ?? 0) < 4;
    if (item !== null) this.items.push(widthOf(item[0].replace(/\[[^[\]]\] $/, '')));
    return isPlain;
  }
}
