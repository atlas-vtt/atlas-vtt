import React from 'react';
import { Check, X, type LucideIcon } from 'lucide-react';

/**
 * Atlas's parts as Atlas's components render them (`Button`, `CloseButton`, `SegmentedControl`, `TagManagerTabs`,
 * `showNotice`'s card, `ToggleSwitch` and the frame `createDialogShell` builds for `confirmAction`), for the rules in `fixtures/atlasKit.css`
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
