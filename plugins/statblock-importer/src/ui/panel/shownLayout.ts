import type { PageLayout } from '../../read/spreads';

/**
 * The layout a book's panel shows: one page where the panel is too narrow for two, else the book's own choice. A book
 * in Zen mode keeps its choice at any width, since its panel has its pages' shape; a tool that gives the panel its
 * frame for a while leaves the pages as they were.
 */
export function shownLayout(chosen: PageLayout, narrow: boolean, zen: boolean): PageLayout {
  return narrow && !zen ? 'single' : chosen;
}
