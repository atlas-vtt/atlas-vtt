import { describe, expect, it } from 'vitest';
import { figureName } from '../../../src/cutOut/names/figureName';
import type { FigurePage, PrintedLine } from '../../../src/cutOut/names/figurePrint';
import { printedName } from '../../../src/cutOut/names/printedName';
import type { Rect } from '../../../src/geometry/rect';

const left: Rect = [35, 205, 275, 445];
const right: Rect = [325, 205, 565, 445];

function line(text: string, x: number, y: number, size = 10, font = 'Serif'): PrintedLine {
  return { text, size, font, rect: [x, y, x + size * text.length / 2, y + size] };
}

function page(lines: PrintedLine[], pictures: Rect[] = [left, right]): FigurePage {
  return { width: 600, height: 800, lines, pictures };
}

const prose = line('The lakes are deep and still, the shore is overgrown, and reeds sway in the wind.', 32, 130);
const heading = (name: string, x: number, y: number): PrintedLine => line(name, x, y, 18, 'Display');
const caption = (name: string, x: number, y: number): PrintedLine => line(name, x, y, 8, 'Script');

function values(x: number, y: number): PrintedLine[] {
  return [line('Guard 14', x, y), line('Vitality 17 (3d8 + 4)', x, y + 12), line('Pace 6', x, y + 24)];
}

describe('the name a book prints for a figure', () => {
  it('chooses by the picture when the two captions refer to the opposite columns', () => {
    const spread = page([
      heading('HILL GUARD', 40, 90), heading('Silver Weasel', 340, 90), prose, ...values(40, 145), ...values(340, 145),
      caption('SILVER', 112, 452), caption('HILL', 405, 452),
      caption('WEASEL', 112, 462), caption('GUARD', 404, 462),
    ]);
    expect(figureName(spread, [42, 225, 228, 411])).toBe('Silver Weasel');
    expect(figureName(spread, right)).toBe('Hill Guard');
  });

  it('takes an isolated caption above the art, joining a word broken at the line end', () => {
    const single = page([prose, caption('THE MOON-', 134, 180), caption('WATCHER', 136, 190)]);
    expect(figureName(single, left)).toBe('The Moonwatcher');
    expect(figureName(single, right)).toBeNull();
  });

  it('keeps printed punctuation and deliberate capitals', () => {
    expect(printedName('STAG OF THE QUEEN’S WOOD')).toBe('Stag of the Queen’s Wood');
    expect(printedName("O'NEILL'S GHOST")).toBe("O'Neill's Ghost");
    expect(printedName('Stoneborn—Longhorn')).toBe('Stoneborn—Longhorn');
    expect(printedName('McRae the Red')).toBe('McRae the Red');
  });

  it('finds the dominant title above an entry, ignoring a repeated running head', () => {
    const running = heading('Northern Shores', 160, 36);
    const single = page([running, line('SILENT STAG', 210, 72, 32, 'Title'), prose, ...values(45, 145), heading('Habits', 45, 490)], [left]);
    expect(figureName(single, left, page([running, prose]))).toBe('Silent Stag');
  });

  it('uses the heading of the column, or the one alongside in the same row', () => {
    const entries = page([heading('Golden Hart', 35, 75), heading('Winter Fox', 325, 75), prose, ...values(35, 145), ...values(325, 145)]);
    expect(figureName(entries, left)).toBe('Golden Hart');
    expect(figureName(entries, right)).toBe('Winter Fox');
    const beside = page([prose, heading('Red Hart', 340, 215), ...values(340, 245), heading('Sun Crow', 340, 548), ...values(340, 580)], [left]);
    expect(figureName(beside, left)).toBe('Red Hart');
  });

  it('keeps neighbouring entries in consideration when only one heading is printed twice', () => {
    const both = page([
      heading('Golden Hart', 40, 90), heading('Winter Fox', 340, 90), prose,
      line('The winter fox grows a long, pale coat.', 330, 480),
      line('The golden hart is a forest spirit.', 40, 480),
      line('Golden Hart', 36, 590, 15, 'Block'),
    ]);
    expect(figureName(both, left)).toBeNull();
    expect(figureName(both, right)).toBeNull();
    expect(figureName(page([...both.lines, ...values(40, 145)]), right)).toBeNull();
    const withValues = page([...both.lines, ...values(40, 145), ...values(340, 145)]);
    expect(figureName(withValues, left)).toBe('Golden Hart');
    expect(figureName(withValues, right)).toBe('Winter Fox');
  });

  it('leaves a figure between entries or far from the title of a shared picture unnamed', () => {
    const between = page([heading('Golden Hart', 35, 75), prose, ...values(35, 145), heading('Winter Fox', 35, 450), ...values(35, 480)], [left]);
    expect(figureName(between, left)).toBeNull();
    const scene = page([heading('Golden Hart', 35, 75), heading('Winter Fox', 325, 75), prose, ...values(35, 145), ...values(325, 145)], [left]);
    expect(figureName(scene, [75, 300, 225, 450])).toBeNull();
  });

  it('rejects a section title repeated with the page number, even when the prose also mentions it', () => {
    const lines = [line('WINTER TRAVEL', 210, 62, 24), line('Winter travel requires warm clothes.', 40, 100)];
    for (const header of ['Winter Travel • 28', '29 — Winter Travel']) {
      expect(figureName(page([line(header, 35, 10), ...lines], [left]), left)).toBeNull();
    }
  });

  it('requires local evidence for a detail of a scene even when the page repeats one name', () => {
    const lines = [heading('Winter Fox', 40, 70), line('Winter Fox', 320, 70, 15, 'Block'), prose, ...values(40, 145)];
    const scene: Rect = [35, 205, 565, 545];
    const detail: Rect = [390, 350, 510, 470];
    expect(figureName(page(lines, [scene]), left)).toBe('Winter Fox');
    expect(figureName(page(lines, [scene]), detail)).toBeNull();
    expect(figureName(page([...lines, caption('Winter Fox', 420, 470)], [scene]), detail)).toBe('Winter Fox');
  });

  it('uses a tab at the feet of the figure even when a different entry is closer', () => {
    const lines = [heading('Winter Fox', 40, 90), prose, ...values(40, 145), line('HILL GUARD', 112, 415, 11, 'Ribbon')];
    expect(figureName(page(lines, [left]), left)).toBe('Hill Guard');
  });

  it('recognises values printed inline or as a bold label and a separate number', () => {
    const title = heading('River Warden', 35, 75);
    const inline = line('Guard: 12 | Vitality: 19 | Resolve: +3', 35, 155);
    const split = [line('Ward', 35, 160), line('12', 60, 160), line('Spirit', 35, 172), line('5d6', 70, 172), line('Pace', 35, 184), line('7', 60, 184)];
    expect(figureName(page([title, prose, inline], [left]), left)).toBe('River Warden');
    expect(figureName(page([title, prose, ...split], [left]), left)).toBe('River Warden');
  });

  it('stops before the next heading and rejects tables and shopping lists', () => {
    for (const rows of [
      ['Rope 10 gp | Shovel 8 gp | Lantern 15 gp'],
      ['Rope 10 gp | Shovel 8 sp | Lantern 15 cp'],
      ['Rope: 10 coins', 'Shovel: 8 coins', 'Lantern: 15 coins'],
      ['1 A sudden storm', '2 The path forks', '3 You find a key'],
      ['Rank 1 +2 2d8', 'Rank 2 +3 3d8', 'Rank 3 +4 4d8'],
      ['Cost 15', 'Weight 3'],
    ]) {
      const table = rows.map((text, i) => line(text, 40, 145 + i * 12));
      expect(figureName(page([heading('Golden Hart', 40, 70), prose, ...table], [left]), left)).toBeNull();
    }
    const next = page([heading('Old Road', 40, 70), heading('New Road', 40, 105), prose, ...values(40, 145)], [left]);
    expect(figureName(next, left)).toBe('New Road');
  });

  it('requires both the values and an independent spelling on a scan', () => {
    const body = line('The moonwalker often hides on bright nights.', 40, 510);
    const lines = [heading('MOONWALKER', 35, 75), prose];
    expect(figureName({ ...page([...lines, body]), scanned: true }, left)).toBeNull();
    expect(figureName({ ...page([...lines, ...values(40, 145)]), scanned: true }, left)).toBeNull();
    expect(figureName({ ...page([...lines, ...values(40, 145), body]), scanned: true }, left)).toBe('Moonwalker');
  });

  it('takes no name from the page across the gutter', () => {
    const portrait = page([line('“You will not see me coming.”', 40, 700)], [left]);
    const facing = page([heading('Moon Fox', 40, 75), line('The moon fox is almost invisible on a winter night.', 40, 110), ...values(40, 145)]);
    expect(figureName(facing, left)).toBe('Moon Fox');
    expect(figureName(portrait, left, facing)).toBeNull();
  });

  it('is no line that sorts a creature by several words', () => {
    expect(figureName(page([heading('Large—Wild—Shy', 40, 75), line('The fox sleeps by day and hunts by night.', 40, 110), ...values(40, 145)]), left)).toBeNull();
    expect(figureName(page([heading('Fox—Longtail', 40, 75), line('The fox sleeps by day and hunts by night.', 40, 110), ...values(40, 145)]), left)).toBe('Fox—Longtail');
  });

  it('rejects sentences, bylines, page furniture and labels for parts of one drawing', () => {
    for (const text of ['A grey cat chases a fox', 'ART BY CARA GREEN', 'Chapter Four', '68', 'PLATE 2', 'A HAWK CHASES A MOUSE OUT OF THE TREE']) {
      expect(figureName(page([prose, caption(text, 100, 435)]), left)).toBeNull();
    }
    expect(figureName(page([prose, caption('A Night Fox', 120, 402), caption('hides under the ice.', 120, 412)]), left)).toBeNull();
    expect(figureName(page([prose, caption('Claws', 50, 261), caption('Tail', 160, 421)]), left)).toBeNull();
  });

  it('does not break a tie or borrow the name of the other picture', () => {
    const spread = page([heading('Red Owl', 40, 55), heading('Ice Owl', 320, 55), prose,
      caption('RED OWL', 80, 310), caption('ICE OWL', 202, 310)]);
    expect(figureName(spread, left)).toBeNull();
    expect(figureName(spread, [650, 400, 780, 530])).toBeNull();
  });
});
