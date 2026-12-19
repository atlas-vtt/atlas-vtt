import { widthOf } from '../../src/panels/panelShape';
import type { PageLayout } from '../../src/read/spreads';
import { spreadShape } from '../../src/ui/read/spreadShape';
import { mountSpread, PAGE, type MountedSpread } from '../ui/pageTurnScene';
import { box, panel, type Box, type Parts } from './bookOnlyPanel';

/** The map behind the panel in a browser test: one colour, unlike any of the panel's. */
export const MAP = [47, 93, 58] as const;

/** A book in book only: its panel in the pages' shape at `height`, at rest or with the pointer over it, its real spread open at `at`. */
export async function hugging(layout: PageLayout, height: number, at: number, idle = true): Promise<{ parts: Parts; spread: MountedSpread }> {
  const shape = spreadShape(PAGE, layout);
  if (!shape) throw new Error('no shape');
  const parts = panel({ width: widthOf(shape, height), height, side: false, bookOnly: true, idle });
  parts.area.replaceChildren();
  const spread = await mountSpread(parts.area, { layout, page: at, pageCount: 12 });
  const drawn = (): number => parts.area.querySelectorAll('.asi-book-page canvas[data-drawn]').length;
  for (let tries = 0; tries < 100 && drawn() === 0; tries++) await new Promise((done) => setTimeout(done, 20));
  return { parts, spread };
}

/** The box every page shown covers together. */
export function pagesBox(parts: Parts): Box {
  const boxes = [...parts.area.querySelectorAll('.asi-book-page')].map((each) => box(each));
  return [Math.min(...boxes.map((each) => each[0])), Math.min(...boxes.map((each) => each[1])), Math.max(...boxes.map((each) => each[2])), Math.max(...boxes.map((each) => each[3]))];
}
