/**
 * A book's floating panel on the Read tab as Atlas's frame and the book's shell mark it up, for browser tests of the
 * importer's stylesheet: the top row, the Read tab's bar, the side panel where open, and the spread with one page. In
 * book only the frame keeps the pages' shape (`data-shaped`), as the layer marks it.
 */

/** Below this width the reader is compact (`usePanelLayout`): its side panel lies over the pages. */
export const COMPACT_PX = 900;
/** Obsidian's variables in a dark theme, enough to see the layout; a page is plain pale paper. */
export const THEME = '--radius-l: 12px; --radius-m: 8px; --background-primary: #1f1f1f; --background-secondary: #161616; --divider-color: #333; --text-normal: #ddd; --text-muted: #999; --input-height: 30px; --interactive-accent: #7a6ae6; color: var(--text-normal); font-family: sans-serif; font-size: 13px;';
export const PAPER = 'background: #f2ede1';

export interface Shape {
  readonly width: number;
  readonly height: number;
  readonly side: boolean;
  readonly bookOnly: boolean;
  readonly idle: boolean;
}

export interface Parts {
  readonly frame: HTMLElement;
  readonly host: HTMLElement;
  readonly header: HTMLElement;
  readonly bar: HTMLElement;
  readonly side: HTMLElement | null;
  readonly area: HTMLElement;
  readonly spread: HTMLElement;
  readonly pages: HTMLElement;
  readonly page: HTMLElement;
}

const buttons = (count: number): string => Array.from({ length: count }, (_, at) => `<button type="button" class="btn btn--icon" aria-label="b${at}" style="width: var(--input-height); height: var(--input-height)"></button>`).join('');

/** The panel as Atlas's frame and the book's shell lay it out, built with its state from the start so no fade runs. */
export function panel({ width, height, side, bookOnly, idle }: Shape, popover = false): Parts {
  const layer = document.createElement('div');
  layer.className = 'asi-importer asi-panel-layer';
  layer.innerHTML = `
    <div class="asi-panels">
      <div class="asi-panel" data-place="floating" data-mode="floating" ${bookOnly ? 'data-shaped' : ''} style="left: 40px; top: 30px; width: ${width}px; height: ${height}px">
        <div class="asi-panel__host asi-importer asi-view" data-atlas-panel="floating" ${idle ? 'data-atlas-panel-idle' : ''}>
          <div class="asi-scan asi-book-shell" data-reading data-panel="floating" ${width < COMPACT_PX ? 'data-narrow' : ''} ${bookOnly ? 'data-book-only' : ''}>
            <header class="asi-header asi-book-header" data-atlas-panel-drag="" data-atlas-panel-bar="header">${buttons(2)}<span class="asi-scan__file">Deep Dwellers</span></header>
            <div class="asi-scan__body">
              <div class="asi-reader" ${side ? 'data-side' : ''} ${width < COMPACT_PX ? 'data-compact' : ''}>
                <div class="asi-book-bar asi-reader-bar" data-atlas-panel-bar="header">${buttons(8)}</div>
                <div class="asi-reader__main">
                  ${side ? `<div class="asi-reader-side" data-atlas-panel-bar="side">${buttons(3)}</div>` : ''}
                  <div class="asi-reader__spread">
                    <div class="asi-book-spread" tabindex="-1">
                      <div class="asi-book-spread__pages">
                        <div class="asi-book-spread__layer">
                          <div class="asi-book-slot" data-side="single"><div class="asi-book-page" style="${PAPER}">${popover ? '<div class="asi-reader-popover" style="left: 400px; top: 10px">Highlight</div>' : ''}</div></div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  document.body.append(layer);
  const find = (selector: string): HTMLElement => {
    const found = layer.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`no ${selector}`);
    return found;
  };
  return {
    frame: find('.asi-panel'),
    host: find('.asi-panel__host'),
    header: find('.asi-book-header'),
    bar: find('.asi-reader-bar'),
    side: layer.querySelector<HTMLElement>('.asi-reader-side'),
    area: find('.asi-reader__spread'),
    spread: find('.asi-book-spread'),
    pages: find('.asi-book-spread__pages'),
    page: find('.asi-book-page'),
  };
}

export type Box = readonly [left: number, top: number, right: number, bottom: number];

export const box = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return [left, top, right, bottom].map((value) => Math.round(value * 2) / 2) as unknown as Box;
};
