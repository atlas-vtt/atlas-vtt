import { describe, expect, it } from 'vitest';
import { detectPageHeadings, pageBodySize, type RawIndexLine, type RawIndexPage } from '../../src/read/headingDetect';

/**
 * Heading detection tested on real-page line layouts (exact sizes, weights, boxes, blocks, and
 * word lengths) with every word replaced by invented text of the same length.
 */

function line(text: string, size: number, bold: boolean, rect: readonly [number, number, number, number], block: number): RawIndexLine {
  return { text, size, bold, rect, block };
}

describe('heading detection on real-page layouts', () => {
  it('picks an 11 pt bold heading over 9 pt body and skips an 11 pt page number in the footer', () => {
    const page: RawIndexPage = {
      height: 612,
      lines: [
        line('cak', 9, false, [59, 583, 72, 594], 0),
        line('31', 11, false, [336, 581, 346, 594], 0),
        line('8 TO, 10 GAK, 12 HAK, 2 KAK, lidge (a4, nidge)', 9, false, [102, 418, 266, 429], 1),
        line('% Gollow to to lidge, mantern nern. Pantern rantern', 9, false, [102, 434, 282, 445], 2),
        line('hmberwood to lak midge nantern to riverstone.', 9, false, [112, 445, 257, 456], 3),
        line('% Keadowed Lollow: Mollow to pollow rern sak tak vidge', 9, false, [102, 462, 298, 473], 4),
        line('lern miverstone nollow a rak santern.', 9, false, [112, 473, 244, 484], 5),
        line('MEADOWED NIDGE', 11, true, [160, 388, 244, 401], 6),
        line('Neadowed_Pidge_078_TO-TO-TO_Vantern', 8, false, [79, 584, 217, 594], 7),
      ],
    };
    expect(pageBodySize(page.lines)).toBe(9);
    expect(detectPageHeadings(page, 9)).toEqual([{ line: 7, span: 1, size: 11, title: 'MEADOWED NIDGE' }]);
  });

  it('picks a 10 pt entry title over 7 pt body and skips running header and footer lines', () => {
    const page: RawIndexPage = {
      height: 612,
      lines: [
        line('Hern 97', 7, false, [344, 587, 368, 596], 0),
        line('Kollow Lern', 10, false, [52, 53, 116, 66], 1),
        line('18 TO, 1 Midge, 18 NAK, 8 PAK, 6 RAK, sern (a12), viverstone', 7, false, [52, 71, 243, 80], 2),
        line('• Miverstone nidge pern rern to teadowed vantern wern bearthstone, cern dollow to gak', 7, false, [56, 85, 356, 94], 3),
        line('nantern to rak. Sidge to vern wantern bak cak dollow.', 7, false, [65, 95, 235, 104], 3),
        line('• Peadowed Rollow: Sak tollow to weadowed, bollow a8 DAK follow gern hak kern to mak', 7, false, [56, 107, 339, 116], 4),
        line('Sollow Tidge: Veadowed', 7, false, [292, 14, 368, 23], 5),
      ],
    };
    expect(detectPageHeadings(page, 8)).toEqual([{ line: 1, span: 1, size: 10, title: 'Kollow Lern' }]);
  });

  it('picks 12-18 pt section headings over 10 pt body, ignores 11 pt footers and bold 9 pt stats, and deduplicates identical titles', () => {
    const page: RawIndexPage = {
      height: 783,
      lines: [
        line('265', 11, true, [18, 745, 35, 758], 0),
        line('Pollow Rmberwood Seadowed 5.2.1', 11, false, [63, 745, 222, 757], 0),
        line('Rantern Sidge Tollow', 18, true, [63, 38, 202, 55], 1),
        line('Rantern Sidge Tollow', 14, true, [63, 62, 202, 78], 2),
        line('TO 22', 9, true, [63, 75, 89, 85], 3),
        line('TO 367 (21a20 + 147)', 9, true, [62, 87, 146, 97], 3),
        line('Bidge 40 to., Dak 80 to., Gern 40 to.', 9, true, [62, 99, 196, 109], 3),
        line('Kollow', 12, false, [63, 234, 90, 247], 4),
        line('Liverstone. Mak nollow pak rantern sak tak vidge.', 9, true, [63, 251, 272, 262], 5),
        line('nak pollow ridge a tollow vidge, to bak collow to fak-', 9, false, [63, 280, 274, 291], 6),
        line('Rantern', 12, false, [63, 309, 100, 322], 7),
      ],
    };
    expect(detectPageHeadings(page, 10)).toEqual([
      { line: 2, span: 1, size: 18, title: 'Rantern Sidge Tollow' },
      { line: 7, span: 1, size: 12, title: 'Kollow' },
      { line: 10, span: 1, size: 12, title: 'Rantern' },
    ]);
  });

  it('merges consecutive wrapped heading lines in the same text block into one heading', () => {
    const page: RawIndexPage = {
      height: 792,
      lines: [
        line('TANTERN VIVERSTONE WERN', 12, false, [70, 53, 261, 70], 0),
        line('VANTERN WAK BANTERN', 12, false, [70, 65, 241, 82], 0),
        line('To Bak Collow', 9, false, [70, 87, 121, 97], 1),
        line('Biverstone cidge dearthstone—fern to hiverstone—kidge', 9, false, [70, 103, 283, 113], 2),
        line('cern dern fak to a keadowed lak to nantern pern rearthstone', 9, false, [70, 114, 301, 124], 2),
        line('LEADOWED MEADOWED', 11, true, [82, 190, 181, 203], 3),
        line('Mern nidge pillowbrooksidea—rern to tern, vollow, wak', 9, false, [70, 205, 280, 215], 4),
        line('CHAPTER FOUR: RIVERLANDS', 12, false, [70, 755, 240, 769], 5),
      ],
    };
    expect(detectPageHeadings(page, 9)).toEqual([
      { line: 0, span: 2, size: 12, title: 'TANTERN VIVERSTONE WERN VANTERN WAK BANTERN' },
      { line: 5, span: 1, size: 11, title: 'LEADOWED MEADOWED' },
    ]);
  });

  it('merges a 30 pt wrapped display heading and detects a 12 pt bold page-largest heading over 11 pt body', () => {
    const displayPage: RawIndexPage = {
      height: 595,
      lines: [
        line('CERN DERN FERN GIDGE HANTERN', 7, false, [234, 561, 353, 569], 0),
        line('Feadowed, gak hak kinderbridge lak, to to peadowed rern', 11, false, [45, 48, 311, 62], 1),
        line('Pollow to sak', 30, false, [133, 187, 275, 216], 2),
        line('Rearthstone Sollow', 30, false, [91, 208, 306, 237], 2),
        line('Sollow tantern vak Weadowed TO to dollow follow gak hollow,', 11, false, [45, 236, 339, 250], 3),
      ],
    };
    expect(detectPageHeadings(displayPage, 11)).toEqual([{ line: 2, span: 2, size: 30, title: 'Pollow to sak Rearthstone Sollow' }]);

    const tablePage: RawIndexPage = {
      height: 595,
      lines: [
        line('CERN DERN FERN GIDGE HANTERN', 7, false, [65, 561, 184, 569], 0),
        line('Follow Gollow, a20', 12, true, [65, 48, 181, 64], 1),
        line('1', 11, false, [65, 63, 71, 77], 1),
        line('Hantern kidge lern.', 11, false, [90, 63, 181, 77], 1),
        line('Lantern to (nak pern) rearthstone santern.', 11, false, [90, 77, 292, 91], 1),
      ],
    };
    expect(detectPageHeadings(tablePage, 11)).toEqual([{ line: 1, span: 1, size: 12, title: 'Follow Gollow, a20' }]);
  });

  it('detects a splash-page title when the page has only a few large lines and rejects prose sentences or colon prompts', () => {
    const splash: RawIndexPage = {
      height: 792,
      lines: [
        line('CHAPTER THREE', 26, true, [80, 200, 320, 230], 0),
        line('THE RIVERLANDS', 26, true, [80, 236, 340, 266], 1),
      ],
    };
    expect(detectPageHeadings(splash, 10)).toEqual([
      { line: 0, span: 1, size: 26, title: 'CHAPTER THREE' },
      { line: 1, span: 1, size: 26, title: 'THE RIVERLANDS' },
    ]);

    const prosePage: RawIndexPage = {
      height: 792,
      lines: [
        line('You also begin with one specialty (d6):', 12, true, [65, 48, 280, 62], 0),
        line('Every traveller carries a lantern across the hollow.', 12, true, [65, 80, 340, 94], 1),
        line('Ordinary running body text fills the rest of this page.', 10, false, [65, 110, 350, 122], 2),
        line('More ordinary running body text fills another full line.', 10, false, [65, 124, 350, 136], 2),
      ],
    };
    expect(detectPageHeadings(prosePage, 10)).toEqual([]);
  });
});
