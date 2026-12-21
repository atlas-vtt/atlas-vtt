import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { StatblockEditorRoot } from '../StatblockEditorRoot';
import type { ValuesSheetProps } from './ValuesSheet';
import './values-sheet.scss';

/** On the sheet's own element, beside the note panel's classes: it fills the element it was given. */
export const VALUES_SHEET_CLASS = 'atlas-sb-values-sheet';

export interface ValuesSheetMount {
  render: (props: ValuesSheetProps) => void;
  /** Takes the sheet out of its element at once; React lets go of it a moment later. */
  unmount: () => void;
}

/**
 * The pane's card over values in `host`, inside the element a note view's panel has
 * (`.atlas-sb-note-panel` and its scroller), so the card gets the panel's classes and theme rules.
 */
export function mountValuesSheet(host: HTMLElement): ValuesSheetMount {
  const panel = host.createDiv({ cls: ['atlas-vtt-plugin', 'atlas-sb-note-panel', VALUES_SHEET_CLASS] });
  const root = createRoot(panel.createDiv({ cls: 'atlas-sb-note-panel__scroll' }));
  return {
    render: (props) => root.render(createElement(StatblockEditorRoot, { surface: { kind: 'values-sheet', props } })),
    unmount: () => {
      panel.remove();
      // Never inside a render of React's: the host's plugin may let go of the sheet from its own.
      queueMicrotask(() => root.unmount());
    },
  };
}
