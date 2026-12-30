import { containsRect, overlapArea, rectArea, rectCentre, rectWidth, type Rect } from '../../geometry/rect';
import { printOf } from './entryValues';
import type { FigurePage, PrintedLine } from './figurePrint';
import { closest, detailOfPicture, distance, entry, pictureOf } from './nearPicture';
import { keyOf, type Candidate } from './printedName';

function sameStyle(a: PrintedLine, b: PrintedLine): boolean {
  return a.font === b.font && a.size === b.size;
}

/** A small setting that repeats a verified name can also identify neighbouring figures. Otherwise
 * look for isolated type around the art, including a tab inside its lower half. */
function captions(page: FigurePage, list: Candidate[], entries: Candidate[], body: number, art: Rect, frame: Rect): Candidate[] {
  const small = list.filter((line) => line.size <= body * 1.15);
  const known = small.filter((line) => entries.some((peer) => peer.key === line.key && peer.size > line.size));
  return small.filter((line) => {
    if (line.size > page.height * 0.02 || distance(line.rect, art) > rectWidth(frame) * 0.4) return false;
    const style = page.lines.filter((other) => sameStyle(line, other));
    if (style.length > 10) return false;
    if (known.some((peer) => sameStyle(line, peer))) return true;
    if (style.length > 2 || page.scanned || style.some((other) => !containsRect(line.rect, other.rect)
      && distance(other.rect, art) < rectWidth(frame) * 0.4)) return false;
    const [x, y] = rectCentre(line.rect);
    const centred = Math.abs(x - rectCentre(art)[0]) < rectWidth(art) * 0.25;
    const foot = y > (art[1] + art[3]) / 2 && y < art[3] && x > art[0] && x < art[2];
    return ((line.size < body * 0.95 && centred) || (foot && line.text === line.text.toUpperCase()) || (page.lines.length === style.length && y > art[3] && centred))
      && !style.some((other) => other.text.length > 50);
  });
}

function singleEntry(title: Candidate, page: FigurePage, list: Candidate[], frame: Rect, picture: Rect | null): string | null {
  const copies = page.lines.filter((line) => line.rect[1] !== title.rect[1] && keyOf(line.text) === title.key);
  if (!copies.length && (frame[1] - title.rect[3] > rectWidth(frame) || list.some((line) => line.size > title.size * 2 && line.text.length > 3))) return null;
  // With no picture bounds, a block below and across the gutter may describe a different subject.
  const [x] = rectCentre(title.rect);
  if (!picture && title.rect[1] > frame[3] && (x < frame[0] || x > frame[2]) && !copies.some((peer) => peer.rect[1] < frame[3])) return null;
  return title.name;
}

/** A stored image can be the paper behind an entire table or the frame around its text. */
function mostlyPrint(page: FigurePage, frame: Rect): boolean {
  const covered = page.lines.reduce((sum, line) => sum + overlapArea(frame, line.rect), 0);
  return covered > rectArea(frame) * 0.25;
}

export function figureName(page: FigurePage, frame: Rect, facing: FigurePage | null = null): string | null {
  if (!overlapArea(frame, [0, 0, page.width, page.height]) || rectCentre(frame)[1] > page.height * 0.93) return null;
  if (!page.lines.some((line) => /\p{L}{3}/u.test(line.text)) || mostlyPrint(page, frame)) return null;
  const { body, list, entries } = printOf(page);
  const picture = pictureOf(page, frame);
  const art = picture ?? frame;
  const other = facing ? printOf(facing) : null;
  const local = list.filter((line) => !other?.list.some((peer) => peer.key === line.key && sameStyle(line, peer)));
  const labels = captions(page, local, [...entries, ...(other?.entries ?? [])], body, art, frame);
  if (labels.length) {
    const pick = closest(labels, art, body * 0.5);
    if (!pick) return null;
    // A short label on a nearby object may be the common prefix of several creature names.
    if (entries.filter((peer) => peer.key.startsWith(pick.key + ' ')).length > 1) return null;
    return pick.name;
  }
  if (!picture && detailOfPicture(page, frame)) return null;
  // A neighbouring heading without values still competes for the picture, even though it cannot supply a name.
  const peers = list.filter((line) => entries.some((peer) => sameStyle(line, peer)));
  if (peers.length === 1) return singleEntry(peers[0]!, page, list, frame, picture);
  if (peers.length > 1) {
    const name = entry(peers, art, page, frame);
    return entries.some((line) => line.name === name) ? name : null;
  }
  // An art page takes no name from the page facing it: a map there would bear the name of whatever creature is described beside it.
  return null;
}
