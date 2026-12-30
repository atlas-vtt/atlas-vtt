import { overlapArea, rectCentre, rectWidth, type Rect } from '../../geometry/rect';
import { pageBodySize } from '../../read/headingDetect';
import type { FigurePage, PrintedLine } from './figurePrint';
import { closest, detailOfPicture, distance, entry, pictureOf } from './nearPicture';
import { candidates, keyOf, printedName, type Candidate } from './printedName';

function sameStyle(a: PrintedLine, b: PrintedLine): boolean {
  return a.font === b.font && a.size === b.size;
}

/** A different setting of the same words is evidence. A running head or a shadow is not. */
function repeatedHeadings(list: Candidate[], page: FigurePage, body: number): Candidate[] {
  const headings = list.filter((line) => line.size >= body * 0.95);
  const copies = page.lines.filter((line) => line.size >= body * 0.95).map((line) => ({
    ...line,
    // Alphabetical headings may put the noun first. Only the matching natural-order printing supplies a name.
    letters: keyOf(line.text).replace(/^[•.]/, '').replace(/^([^,]+), ([^,]+)$/, '$2 $1').replaceAll(' ', ''),
  }));
  const repeated = headings.filter((line) => {
    if (headings.some((peer) => peer.key === line.key && (peer.font !== line.font || Math.abs(peer.size - line.size) > line.size * 0.08))) return true;
    // A scan may put spaces inside a word. Keep the intact printing when the letters agree.
    const letters = line.key.replaceAll(' ', '');
    return copies.some((peer) => !sameStyle(line, peer) && peer.letters === letters && peer.text.length > line.text.length);
  });
  // Repetition identifies a heading style. Other entries set in it still belong to their own pictures.
  return headings.filter((line) => repeated.includes(line)
    || (line.size >= body * 1.3 && repeated.some((peer) => sameStyle(line, peer))));
}

function echoed(line: Candidate, page: FigurePage): boolean {
  return page.lines.some((other) => {
    if (other.size > line.size || other.text.length <= line.name.length) return false;
    const prose = keyOf(other.text);
    const pos = prose.indexOf(line.key);
    if (pos < 0) return false;
    const tail = prose.slice(pos + line.key.length);
    return !/\p{L}/u.test(prose[pos - 1] ?? '') && !/^\p{L}/u.test(tail.replace(/^s\b/, ''));
  });
}

/** Short labels in a face used for captions. An entry elsewhere on the spread can establish that face for its neighbours. */
function captions(page: FigurePage, list: Candidate[], other: Candidate[], body: number, art: Rect, frame: Rect): Candidate[] {
  const small = list.filter((line) => line.size <= body * 1.1);
  const display = [...list, ...other];
  const confirmed = small.filter((line) => display.some((peer) => peer.size > line.size * 1.2 && peer.key === line.key)
    || page.lines.some((peer) => peer.size > line.size * 1.2 && keyOf(peer.text.replace(/^\d+\.\s*/, '')) === line.key));
  return small.filter((line) => distance(line.rect, art) < rectWidth(frame) * 0.4 && confirmed.some((peer) => sameStyle(line, peer)));
}

/** Without a second printing, require an isolated label at a picture, away from paragraphs and clusters of callouts. */
function label(page: FigurePage, list: Candidate[], body: number, picture: Rect): string | null {
  const nearby = list.filter((line) => line.size <= body * 1.1 && distance(line.rect, picture) < rectWidth(picture) * 0.35
    && page.lines.filter((other) => other.font === line.font).length <= 4);
  const line = nearby[0];
  if (!line || nearby.length !== 1) return null;
  const aligned = Math.abs(rectCentre(line.rect)[0] - rectCentre(picture)[0]) < rectWidth(picture) * 0.2;
  const alone = page.lines.every((other) => other.font === line.font || !/\p{L}/u.test(other.text));
  return line.size < body || aligned || alone ? line.name : null;
}

/** A chapter or section title often doubles as the running head beside the page number. */
function runningHead(page: FigurePage, title: Candidate): boolean {
  return page.lines.some((line) => (line.rect[3] < page.height * 0.05 || line.rect[1] > page.height * 0.95)
    && keyOf(line.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')) === title.key);
}

function heading(page: FigurePage, list: Candidate[], body: number, art: Rect, frame: Rect): string | null {
  const large = list.filter((line) => line.size >= body * 1.3 && line.size > page.height * 0.01);
  const largest = Math.max(...large.map((line) => line.size));
  const tops = large.filter((line) => line.size >= largest * 0.94);
  const title = tops[0];
  if (!title || title.size > page.height * 0.09 || runningHead(page, title)) return null;

  // Several entries on the page repeat one heading style. A row of short table labels is not such a layout.
  const entries = large.filter((line) => line.size >= body * 1.5 || (line.size === largest && echoed(line, page)));
  const peers = entries.filter((line) => entries.some((other) => sameStyle(line, other) && other.key !== line.key));
  const first = peers[0];
  if (first && peers.length <= 6 && peers.every((line) => sameStyle(line, first))
    && (first.size === largest || (first.size > largest / 2 && first.font !== title.font))
    && (peers.length <= 3 || peers.some((line) => Math.abs(line.rect[1] - first.rect[1]) > first.size))) {
    return entry(peers, art, page, frame);
  }

  if (tops.some((line) => line !== title && line.font === title.font)) return null;
  const sub = large.find((line) => title.key.startsWith(line.key + ' ') && echoed(line, page));
  if (sub) return sub.name;
  const singular = list.find((line) => title.key === line.key + 's');
  if (singular) return singular.name;
  // A scan may insert a gap or a hyphen. Only repair it if the prose supplies the joined word.
  if (page.scanned && /[- ]/.test(title.key) && !echoed(title, page)) {
    const gap = title.key.includes('-') ? '-' : ' ';
    const joined = { ...title, name: title.name.replaceAll(gap, ''), key: title.key.replaceAll(gap, '') };
    if (echoed(joined, page)) return printedName(joined.name.toUpperCase());
    if (gap === '-') return null;
  }
  const named = tops.filter((line) => echoed(line, page));
  if (named.length === 1) return named[0]!.name;
  if (tops.length !== 1) return null;
  const middle = Math.abs(rectCentre(title.rect)[0] - page.width / 2) < page.width * 0.1;
  if (middle && largest >= body * 2 && title.rect[1] < page.height * 0.15 && body < page.height * 0.016) return title.name;
  if (title.rect[1] > page.height * 0.4 && Math.abs(frame[3] - title.rect[1]) < page.height * 0.08 && largest >= body * 1.5
    && !large.some((line) => line !== title && Math.abs(line.rect[1] - title.rect[1]) < title.size)) return title.name;
  return null;
}

/** A caption matching display type, even in the other column or overleaf, outweighs the heading beside the art. */
export function figureName(page: FigurePage, frame: Rect, facing: FigurePage | null = null): string | null {
  if (!overlapArea(frame, [0, 0, page.width, page.height]) || !page.lines.some((line) => /\p{L}{3}/u.test(line.text))) return null;
  const body = pageBodySize(page.lines);
  // A map or index full of labels gives no reliable way to associate a single one with the figure.
  const local = candidates(page);
  if (local.length > 64) return null;
  const picture = pictureOf(page, frame);
  const art = picture ?? frame;
  const other = facing ? candidates(facing) : [];
  const list = local.filter((line) => !other.some((peer) => peer.key === line.key && sameStyle(line, peer)));
  const labels = captions(page, list, other, body, art, frame);
  if (labels.length) return closest(labels, art, body * 0.5)?.name ?? null;
  if (!picture && detailOfPicture(page, frame)) return null;
  const repeated = repeatedHeadings(list, page, body);
  if (repeated.length) {
    if (new Set(repeated.map((line) => line.key)).size === 1) return repeated[0]!.name;
    return entry(repeated, art, page, frame);
  }
  if (picture || page.pictures.length === 0) {
    const name = label(page, list, body, art);
    if (name) return name;
  }
  if (page.lines.length <= 10 && facing) {
    const facingBody = pageBodySize(facing.lines);
    const titles = other.filter((line) => line.size > facingBody * 1.35 && !runningHead(facing, line) && echoed(line, facing));
    if (titles.length === 1) return titles[0]!.name;
  }
  const name = heading(page, list, body, art, frame);
  if (name || !page.scanned) return name;
  // OCR sizes can miss the distinction between capitals and body text.
  const capitals = list.filter((line) => line.size >= body && line.size < body * 1.3 && line.text === line.text.toUpperCase() && echoed(line, page));
  return capitals.length === 1 ? capitals[0]!.name : null;
}
