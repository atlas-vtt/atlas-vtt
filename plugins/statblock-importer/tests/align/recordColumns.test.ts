import { describe, expect, it } from 'vitest';
import type { BookLine, LineSpan } from '../../src/detect/detectTypes';
import { recordColumns } from '../../src/textReader/align/recordColumns';
import { withRaisedSpans } from '../../src/textReader/align/spanLines';

/** A line at `y` whose runs start where given; each character is 5 points wide, text 10 points high unless `size` says. */
function line(index: number, y: number, runs: readonly (readonly [text: string, x: number])[], size = 10): BookLine {
  const spans: LineSpan[] = runs.map(([text, x], at) => ({
    id: `p0:s${index * 10 + at}`, raw: [`p0:s${index * 10 + at}`], text, bbox: [x, y, x + text.length * 5, y + size], look: `Sans|${size}|000000`, face: 'Sans', size, color: 0, bold: false, italic: false, symbol: false,
  }));
  const x0 = Math.min(...spans.map((span) => span.bbox[0])), x1 = Math.max(...spans.map((span) => span.bbox[2]));
  return {
    index, id: `l${index}`, page: 0, region: 0, column: 0, container: null, block: index, bbox: [x0, y, x1, y + size], regionBox: [0, 0, 600, 800],
    text: runs.map(([text]) => text).join(' '), spans, look: `Sans|${size}|000000`, size, bullet: false, onArt: false, endHyphen: null,
  };
}

const texts = (lines: readonly BookLine[]): string[] => lines.map((each) => each.text);

describe('record columns', () => {
  it('reads a column of tags, a column of attacks with its wrapped lines and a box of defences each on its own, left to right', () => {
    const lines = [
      line(0, 100, [['Large', 50], ['Initiative: +8', 150], ['AC 18', 450]]),
      line(1, 112, [['Spoiler', 50], ['Bite +8 vs. AC', 150], ['PD 16', 450]]),
      line(2, 124, [['Undead', 50], ['Hit: the target is', 150], ['HP 20', 450]]),
      line(3, 136, [['dazed until its next turn.', 150]]),
    ];
    expect(texts(recordColumns(lines))).toEqual(['Large', 'Spoiler', 'Undead', 'Initiative: +8', 'Bite +8 vs. AC', 'Hit: the target is', 'dazed until its next turn.', 'AC 18', 'PD 16', 'HP 20']);
  });

  it('gives each column its own column, so a paragraph does not run on from the bottom of one into the top of the next', () => {
    const lines = [
      line(0, 100, [['Large', 50], ['Initiative: +8', 150]]),
      line(1, 112, [['Spoiler', 50], ['Bite +8 vs. AC', 150]]),
      line(2, 124, [['Undead', 50], ['Hit: dazed', 150]]),
      line(3, 136, [['until the end of its next turn, as written.', 150]]),
    ];
    const read = recordColumns(lines);
    expect(new Set(read.slice(0, 3).map((each) => each.column)).size).toBe(1);
    expect(read[3]?.column).not.toBe(read[0]?.column);
  });

  it('keeps a row that runs across the columns as one line, and reads the columns on either side of it apart', () => {
    const lines = [
      line(0, 100, [['Large', 50], ['Claws +5', 150]]),
      line(1, 112, [['Beast', 50], ['Hit: 7 damage', 150]]),
      line(2, 124, [['Mook', 50], ['Bite +3', 150]]),
      line(3, 136, [['and it holds on until it is killed outright.', 150]]),
      line(4, 150, [['Nastier Specials: a rule that runs right across the frame', 50]]),
    ];
    expect(texts(recordColumns(lines))).toEqual(['Large', 'Beast', 'Mook', 'Claws +5', 'Hit: 7 damage', 'Bite +3', 'and it holds on until it is killed outright.', 'Nastier Specials: a rule that runs right across the frame']);
  });

  it('joins pieces of one row the page cut into separate lines before reading its columns', () => {
    const lines = [
      line(0, 100, [['Normal', 50], ['Initiative: +10', 150]]),
      line(1, 100, [['AC 20', 450]]),
      line(2, 112, [['Mook', 50], ['Sword +10', 150]]),
      line(3, 112, [['vs. AC', 200]]),
      line(4, 112, [['PD 18', 450]]),
      line(5, 124, [['Undead', 50], ['Hit: 5', 150], ['MD 14', 450]]),
      line(6, 136, [['Resist weapons: half damage.', 150]]),
    ];
    expect(texts(recordColumns(lines))).toEqual(['Normal', 'Mook', 'Undead', 'Initiative: +10', 'Sword +10 vs. AC', 'Hit: 5', 'Resist weapons: half damage.', 'AC 20', 'PD 18', 'MD 14']);
  });

  it('takes a rider indented under its attack, and its hanging lines, into the attack column', () => {
    const lines = [
      line(0, 100, [['Normal', 50], ['Initiative: +9', 150], ['AC 20', 450]]),
      line(1, 112, [['Troop', 50], ['Echoing blade +9 vs. AC', 150], ['PD 17', 450]]),
      line(2, 124, [['Humanoid', 50], ['Natural even hit: a duplicate', 159], ['HP 52', 450]]),
      line(3, 136, [['appears next to another enemy nearby', 168]]),
      line(4, 148, [['and makes an identical attack on it.', 168]]),
    ];
    expect(texts(recordColumns(lines))).toEqual(['Normal', 'Troop', 'Humanoid', 'Initiative: +9', 'Echoing blade +9 vs. AC', 'Natural even hit: a duplicate', 'appears next to another enemy nearby', 'and makes an identical attack on it.', 'AC 20', 'PD 17', 'HP 52']);
  });

  it('reads the column that starts rows above first, and a box set beside its lower lines after it', () => {
    const lines = [
      line(0, 100, [['Motive: hunger', 150]]),
      line(1, 112, [['Combat: it bites with its tusks for 5 points', 150]]),
      line(2, 124, [['of damage and pounces on prey from cover.', 165]]),
      line(3, 136, [['Intrusion:', 50], ['Interaction: it is cunning, and when', 150]]),
      line(4, 148, [['the wound', 50], ['the prey is strong it breaks off.', 165]]),
      line(5, 160, [['bleeds.', 50], ['Use: a standby for cold wild lands.', 150]]),
    ];
    expect(texts(recordColumns(lines))).toEqual([
      'Motive: hunger', 'Combat: it bites with its tusks for 5 points', 'of damage and pounces on prey from cover.', 'Interaction: it is cunning, and when',
      'the prey is strong it breaks off.', 'Use: a standby for cold wild lands.', 'Intrusion:', 'the wound', 'bleeds.',
    ]);
  });

  it('reads the columns apart where the tags run as long as the attacks beside them', () => {
    const lines = [
      line(0, 100, [['Normal', 50], ['Initiative: +9', 150]]),
      line(1, 112, [['Blocker', 50], ['Raking claws +11 vs. AC', 150]]),
      line(2, 124, [['Beast', 50], ['Natural even hit: the target takes a', 159]]),
      line(3, 136, [['Demon', 50]]),
      line(4, 136, [['penalty until the end of the battle.', 168]]),
    ];
    expect(texts(recordColumns(lines))).toEqual(['Normal', 'Blocker', 'Beast', 'Demon', 'Initiative: +9', 'Raking claws +11 vs. AC', 'Natural even hit: the target takes a', 'penalty until the end of the battle.']);
  });

  it('leaves a table as it is, where every row fills the first column', () => {
    const lines = [
      line(0, 100, [['Right leg', 50], ['01-04', 150], ['3/5', 250]]),
      line(1, 112, [['Left leg', 50], ['05-08', 150], ['3/5', 250]]),
      line(2, 124, [['Abdomen', 50], ['09-11', 150], ['3/5', 250]]),
    ];
    expect(recordColumns(lines)).toEqual(lines);
    // A cell carried onto a line of its own is no column's running text.
    const carried = [...lines, line(3, 136, [['Grab', 50], ['80% 2D3', 150], ['12', 250]]), line(4, 148, [['(see below)', 150]])];
    expect(recordColumns(carried)).toEqual(carried);
  });

  it('keeps a table whole that stands left of a column of wrapped lines, and reads the column after it', () => {
    const lines = [
      line(0, 100, [['STR 11', 50], ['Effort 55%', 120], ['Move: 10', 300]]),
      line(1, 112, [['CON 13', 50], ['Stamina 65%', 120], ['Attacks: Rapier 50%,', 300]]),
      line(2, 124, [['SIZ 11', 50], ['Luck 80%', 120], ['Skills: Dodge 50%,', 300]]),
      line(3, 136, [['Listen 35%, Ride 40%, Spot 35%, Stealth 50%.', 300]]),
    ];
    expect(texts(recordColumns(lines))).toEqual(['STR 11 Effort 55%', 'CON 13 Stamina 65%', 'SIZ 11 Luck 80%', 'Move: 10', 'Attacks: Rapier 50%,', 'Skills: Dodge 50%,', 'Listen 35%, Ride 40%, Spot 35%, Stealth 50%.']);
  });

  it('leaves labels ending in a colon with their values set in a column beside them, wrapped values and all', () => {
    const lines = [
      line(0, 100, [['Frequency:', 50], ['Rare', 150]]),
      line(1, 112, [['Armour Class:', 50], ['Determined by armour', 150]]),
      line(2, 124, [['worn', 150]]),
      line(3, 136, [['Alignment:', 50], ['Lawful good', 150]]),
    ];
    expect(recordColumns(lines)).toEqual(lines);
  });

  it('leaves running text and a record without gutters as they are', () => {
    const lines = [line(0, 100, [['Armor Class 15', 50]]), line(1, 112, [['Hit Points 30', 50]]), line(2, 124, [['Speed 30 ft.', 50]])];
    expect(recordColumns(lines)).toEqual(lines);
  });
});

describe('raised spans', () => {
  it('joins a small span set within the height of the line after or before it to that line, in place by x', () => {
    const raised = line(0, 99, [['rd', 65]], 6);
    const read = withRaisedSpans([raised, line(1, 100, [['3', 60], ['level', 78]])]);
    expect(texts(read)).toEqual(['3rd level']);
    expect(read[0]?.index).toBe(1);
    expect(texts(withRaisedSpans([line(0, 100, [['Mook (5', 60], [')', 110]]), line(1, 99, [['th', 95]], 6)]))).toEqual(['Mook (5th )']);
  });

  it('leaves a small line on its own height, and lines of one size, as they are', () => {
    const lines = [line(0, 100, [['Stats', 50]]), line(1, 115, [['a footnote', 50]], 6), line(2, 125, [['More text', 50]])];
    expect(withRaisedSpans(lines)).toEqual(lines);
  });
});
