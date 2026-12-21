import React from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { Check, Keyboard, X, type LucideIcon } from 'lucide-react';

/**
 * Atlas's parts as Atlas's components render them (`Button`, `CloseButton`, `SegmentedControl`, `TagManagerTabs`,
 * `showNotice`'s card, `ToggleSwitch`, `DropdownSliderRow` and the frame `createDialogShell` builds for `confirmAction`), for the rules in `fixtures/atlasKit.css`
 * to draw.
 */

const h = React.createElement;

export type AtlasVariant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost';

export function atlasButton(variant: AtlasVariant, size: 'default' | 'sm' | 'icon', label: string, disabled = false): React.ReactElement {
  const cls = size === 'default' ? `btn btn--${variant}` : `btn btn--${variant} btn--${size}`;
  return h('button', { type: 'button', className: cls, disabled }, label);
}

export function atlasClose(): React.ReactElement {
  return h('button', { type: 'button', className: 'btn btn--ghost btn--icon atlas-close-btn', 'aria-label': 'Close' }, h(X));
}

export function atlasSegmented(labels: readonly string[], chosen: number): React.ReactElement {
  return h('div', { className: 'atlas-segmented', role: 'radiogroup' },
    ...labels.map((label, at) => h('button', { key: label, type: 'button', role: 'radio', 'aria-checked': at === chosen, className: `btn btn--ghost atlas-segmented__option${at === chosen ? ' atlas-active' : ''}` }, label)));
}

/** The tag manager's tab switcher, Atlas's small segmented control that shows its options muted until chosen. */
export function atlasTabs(labels: readonly string[], chosen: number): React.ReactElement {
  return h('div', { className: 'atlas-tag-manager-tabs' }, h('div', { className: 'atlas-tab-switcher', role: 'tablist' },
    ...labels.map((label, at) => h('button', { key: label, type: 'button', role: 'tab', 'aria-selected': at === chosen, className: `atlas-tab-button${at === chosen ? ' atlas-active' : ''}` },
      h('span', { className: 'atlas-tab-button__label' }, label)))));
}

/** A notice as Atlas's `showNotice` leaves it, in Obsidian's container as Atlas marks it. */
export function atlasNotice(message: string): React.ReactElement {
  return h('div', { className: 'notice-container atlas-notice-host' }, h('div', { className: 'notice atlas-notice', role: 'status' }, message));
}

export function atlasToggle(on: boolean, size: 'm' | 's' | 'xs'): React.ReactElement {
  const state = on ? 'on' : 'off';
  return h('div', { className: size === 'm' ? 'atlas-toggle' : `atlas-toggle atlas-toggle--${size}`, role: 'switch', 'aria-checked': on, tabIndex: 0 },
    h('div', { className: `atlas-toggle__switch atlas-toggle__switch--${state}` },
      h('div', { className: `atlas-toggle__thumb atlas-toggle__thumb--${state}` }, size === 'm' ? h(on ? Check : X, { className: 'atlas-toggle__icon' }) : null)));
}

/** A menu's slider row as `DropdownSliderRow` renders it, its slider as `primitives/slider.tsx` does. */
export function atlasSliderRow(label: string, value: number, max: number, shown: string): React.ReactElement {
  return h('div', { className: 'atlas-dropdown-slider-row' },
    h('div', { className: 'atlas-dropdown-slider-row__head' },
      h('span', { className: 'atlas-dropdown-label' }, label),
      h('span', { className: 'atlas-dropdown-slider-row__value' }, shown)),
    h(SliderPrimitive.Root, { className: 'slider-root', value: [value], min: 0, max, step: 1 },
      h(SliderPrimitive.Track, { className: 'slider-track' }, h(SliderPrimitive.Range, { className: 'slider-range' })),
      h(SliderPrimitive.Thumb, { className: 'slider-thumb', 'aria-valuetext': shown })));
}

export interface DialogText {
  readonly title: string;
  readonly icon: LucideIcon;
  readonly message: string;
  readonly cancel: string;
  readonly confirm: string;
}

/** A confirmation as `confirmAction` shows one, with a destructive choice, centred in its box. */
export function atlasConfirm({ title, icon, message, cancel, confirm }: DialogText): React.ReactElement {
  return h('div', { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' } },
    h('div', { className: 'atlas-text-dialog atlas-text-dialog--confirm', role: 'dialog', tabIndex: -1 },
      h('div', { className: 'atlas-text-dialog__header' },
        h('h3', { className: 'atlas-text-dialog__title' }, h('span', { className: 'atlas-text-dialog__icon', 'aria-hidden': true }, h(icon)), h('span', null, title)),
        atlasClose()),
      h('div', { className: 'atlas-text-dialog__body' }, h('p', { className: 'atlas-text-dialog__message' }, message)),
      h('div', { className: 'atlas-text-dialog__footer' }, atlasButton('outline', 'sm', cancel), atlasButton('destructive', 'sm', confirm))));
}

export interface CheatSheetPartSection {
  readonly title: string;
  readonly rows: readonly { readonly id: string; readonly label: string; readonly combos: readonly (readonly string[])[]; readonly gesture?: string }[];
}

/** Atlas's cheat sheet (`HotkeyHelp.tsx`), centred in its box with the sections and footer given. */
export function atlasCheatSheet(title: string, sections: readonly CheatSheetPartSection[], footer: string, orText = 'or'): React.ReactElement {
  return h('div', { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: '24px' } },
    h('div', { className: 'atlas-cheat-sheet', role: 'dialog', tabIndex: -1 },
      h('header', { className: 'atlas-cheat-sheet__header' },
        h('h2', null, h(Keyboard, { 'aria-hidden': true }), title),
        atlasClose()),
      h('div', { className: 'atlas-cheat-sheet__body' },
        h('div', { className: 'atlas-cheat-sheet__sections' },
          ...sections.map((section) => h('section', { key: section.title, className: 'atlas-cheat-sheet__section' },
            h('h3', null, section.title),
            h('dl', null,
              ...section.rows.map((row) => h('div', { key: row.id, className: 'atlas-cheat-sheet__row' },
                h('dt', null, row.label),
                h('dd', null,
                  h('span', { className: 'atlas-cheat-sheet__keys' },
                    ...row.combos.flatMap((caps, index) => [
                      ...(index > 0 ? [h('span', { key: `or-${index}`, className: 'atlas-cheat-sheet__or' }, orText)] : []),
                      h('kbd', { key: `combo-${index}`, className: 'atlas-cheat-sheet__combo' },
                        ...caps.map((cap, capIndex) => h('kbd', { key: capIndex, className: 'atlas-cheat-sheet__cap' }, cap))),
                    ]),
                    ...(row.gesture ? [h('span', { key: 'gesture', className: 'atlas-cheat-sheet__gesture' }, row.gesture)] : [])))))))))),
      h('footer', { className: 'atlas-cheat-sheet__footer' }, footer)));
}
