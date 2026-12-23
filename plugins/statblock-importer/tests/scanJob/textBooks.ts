import { createHash } from 'node:crypto';
import { LAYOUT_B } from '../../src/profiles/builtIn/layout-b';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import type { BoxReading, ReaderPages, ScanStatblockReader } from '../../src/scanJob/reading/statblockReader';
import { loadMupdf } from '../../src/source/mupdfLoader';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import type { CallOptions } from '../../src/worker/PdfWorkerClient';
import type { OpenResult } from '../../src/worker/protocol';
import { WorkerHost } from '../../src/worker/workerHost';
import { makeTextBook, type DrawnStatblock, type TextLine, type TextStatblock } from '../fixtures/pdf/makeTextBook';

/**
 * Books with a text layer for the text reader's tests, every statblock invented, and their pages as
 * a job hands them to a reader: the PDF open in the worker's own code, run in this thread. No line
 * repeats at one place on every page, which the reading would take for a running head.
 */

const NAMES = ['Mire', 'Thornback', 'Ash', 'Glass', 'Hollow', 'Reed'].flatMap((first) => ['Lantern', 'Heron', 'Warden', 'Crawler'].map((second) => `${first} ${second}`));

/** Lines a test adds to statblock `at` of an invented book, after the lines the book gives it. */
export type MoreLines = (at: number) => readonly TextLine[];

/**
 * Statblocks set as the known layout D sets them: the name, one stat line with each value before its label, bullets;
 * the first `count` of them, the first `armored` of which print their Armor. A label in a line `more` adds is set in the
 * names' font.
 */
export function layoutDBook(count = NAMES.length, more: MoreLines = () => [], armored = count): Promise<{ bytes: Uint8Array; drawn: DrawnStatblock[] }> {
  const statblocks: TextStatblock[] = NAMES.slice(0, count).map((name, at) => ({
    name,
    lines: [`${4 + at} HP,${at < armored ? ` ${at % 3} Armor,` : ''} ${8 + at} STR, ${14 - (at % 9)} DEX, ${10 + (at % 4)} WIL, claws (d${6 + 2 * (at % 2)})`, `• It hunts along the ${at % 2 ? 'reeds' : 'stones'} at dusk, ${at + 2} nights a month.`, `• Critical Damage: The target is dragged ${at + 5} feet into the water.`, ...more(at)],
  }));
  return makeTextBook({ fonts: { name: 'ParadigmPro-Bold', body: 'ParadigmPro-Regular', label: 'ParadigmPro-Bold' }, nameSize: 11, bodySize: 9, nameColour: { r: 0x20 / 255, g: 0x15 / 255, b: 0x0b / 255 } }, statblocks);
}

const FIVE_E_FONTS = { name: 'Fenwick-SemiBold', body: 'Fenwick-Regular', label: 'Fenwick-Bold' };

const SENSES = (at: number): string => `Darkvision ${30 + 5 * at} ft.; Passive Perception ${10 + at}`;

/**
 * `count` statblocks in the 2024 layout of the fifth edition, set in fonts no shipped profile knows; the first
 * `withGear` print a Gear line after their Skills, as a book's few armed creatures do.
 */
export function fiveEBook(withGear = 0, count = 20, more: MoreLines = () => [], senses: (at: number) => string | Omit<Exclude<TextLine, string>, 'label'> = SENSES): Promise<{ bytes: Uint8Array; drawn: DrawnStatblock[] }> {
  const statblocks: TextStatblock[] = NAMES.slice(0, count).map((name, at) => ({
    name,
    lines: [
      `${['Tiny', 'Small', 'Medium', 'Large'][at % 4] ?? 'Small'} Fey, ${['Neutral', 'Chaotic Neutral', 'Lawful Evil', 'Unaligned', 'Neutral Good'][at % 5] ?? 'Neutral'}`,
      { label: 'AC', text: `${11 + at}  Initiative +${at} (${10 + at})` },
      { label: 'HP', text: `${7 + at} (${2 + at}d6)` },
      { label: 'Speed', text: `${20 + at} ft.` },
      `STR ${6 + at} +0 +0 DEX ${8 + at} +1 +1 CON ${5 + at} +0 +0`,
      `INT ${4 + at} +0 +0 WIS ${7 + at} +0 +0 CHA ${3 + at} -1 -1`,
      { label: 'Skills', text: `Stealth +${3 + at}` },
      ...(at < withGear ? [{ label: 'Gear', text: `Reed Spear, Net (${at + 1})` }] : []),
      { label: 'Senses', ...((line) => (typeof line === 'string' ? { text: line } : line))(senses(at)) },
      { label: 'Languages', text: ['Sylvan', 'Common', 'Elvish and Sylvan', 'none'][at % 4] ?? 'none' },
      { label: 'CR', text: `${at + 1} (XP ${100 * (at + 1)}; PB +2)` },
      ...Array.from({ length: at % 3 }, (_, trait) => ({ label: `Trait ${trait + 1}.`, text: `It glows faintly ${at + trait} times a night.` })),
      ...more(at),
    ],
  }));
  return makeTextBook({ fonts: FIVE_E_FONTS, nameSize: 15, bodySize: 9, nameColour: { r: 0x8c / 255, g: 0x22 / 255, b: 0x20 / 255 } }, statblocks);
}

/** Two short passages of prose under headings: text with no statblock in it. */
export function proseBook(): Promise<{ bytes: Uint8Array; drawn: DrawnStatblock[] }> {
  return makeTextBook({ fonts: { name: FIVE_E_FONTS.name, body: FIVE_E_FONTS.body }, nameSize: 15, bodySize: 9, nameColour: { r: 0, g: 0, b: 0 } }, [
    { name: 'On the roads', lines: ['The roads of the valley run along the river and climb to the passes where the snow lies late into the spring.', 'Travellers keep to the inns.'] },
    { name: 'Weather', lines: ['Rain comes from the west in the autumn, and the fog lies in the valley for days.'] },
  ]);
}

/** A profile of the vault for that book: the 2024 layout as the shipped profile knows it, in the book's own fonts. */
export const FIVE_E_PROFILE: ReadingProfile = {
  ...LAYOUT_B,
  id: 'fenwick-layout-q1w2e3',
  name: 'Fenwick layout',
  recognise: { ...LAYOUT_B.recognise, fonts: [FIVE_E_FONTS.name, FIVE_E_FONTS.body, FIVE_E_FONTS.label] },
  variants: LAYOUT_B.variants.map((variant) => ({ ...variant, start: `${FIVE_E_FONTS.name}~47|15|8c2220` })),
};

/** The book open in the worker's code, and its pages as a reader gets them; this thread draws no pages. */
export async function textPages(bytes: Uint8Array): Promise<{ pages: ReaderPages; info: PdfDocInfo }> {
  const host = new WorkerHost({ loadRuntime: loadMupdf, sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')) });
  const opened = (await host.handle({ method: 'open', file: new Blob([bytes]) })).result as OpenResult;
  if (opened.kind !== 'opened') throw new Error('The book did not open.');
  const { info } = opened;
  const call = async (request: Parameters<WorkerHost['handle']>[0], options?: CallOptions): Promise<unknown> => (await host.handle(request, (progress) => Promise.resolve(options?.onProgress?.(progress)))).result;
  const worker = { call } as unknown as ReaderPages['worker'];
  const none = (): Promise<never> => Promise.reject(new Error('The text is read without pictures of pages.'));
  return { info, pages: { worker, skipped: [], pageCount: () => info.pageCount, pageSize: (page) => info.pages[page] ?? { width: 0, height: 0 }, layerLines: none, renderGray: none } };
}

/** What a scan reader standing in was asked. */
export interface ScanAsked {
  readonly reads: (number | null)[];
  readonly boxes: number[];
}

/** A scan reader that finds nothing and reads every box as `box`, and notes what it was asked: from where it read, and which pages' boxes. */
export function scanStandIn(asked: ScanAsked, box: BoxReading = { fields: {}, doubts: [] }, version = 1): ScanStatblockReader {
  return {
    version,
    template: 'builtin:5e-2024-monster',
    read: (_pages, _signal, _progress, from) => {
      asked.reads.push(from?.nextPage ?? null);
      return Promise.resolve({ reader: { reader: 'scan', version }, template: 'builtin:5e-2024-monster', statblocks: [], complete: true });
    },
    readBox: (_pages, page) => {
      asked.boxes.push(page);
      return Promise.resolve(box);
    },
  };
}
