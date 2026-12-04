import React, { useCallback, useMemo, useState } from 'react';
import type { SoundLibrary } from '../../../../../soundLibrary/SoundLibrary';
import { MusicPacksPanel } from './MusicPacksPanel';

/** How the library's offers open the starter music's panel. */
export interface MusicPacksControl {
  /** Whether the panel is open: what an offer's `aria-expanded` says. */
  open: boolean;
  /** Opens the panel from `opener`, or closes it where it is open. */
  toggle: (opener: HTMLElement) => void;
  /** Opens the panel from `opener`, as the music root's ⋯ menu does. */
  show: (opener: HTMLElement) => void;
  /** On an offer: tells the panel when the offer leaves, so it stands at the music root from then on. */
  offerRef: (element: HTMLElement | null) => (() => void) | undefined;
  /** On the music root's row in the rail. */
  rootRef: (element: HTMLElement | null) => void;
}

interface Opened {
  opener: HTMLElement;
  /** The opener has left (the offer hid once the folder was linked or every pack was there): the panel stands at the music root. */
  atRoot: boolean;
}

/**
 * The library's one starter music panel. It stands at what opened it until that leaves, then at the music root's
 * row for as long as it stays open, so it neither closes nor jumps back and forth while the offer leaves and
 * returns, nor when the page under it turns from the first steps into the rail. It opens only on a press, and
 * closes once there is nothing left to stand at.
 */
export function useMusicPacksPanel(library: SoundLibrary): { control: MusicPacksControl; panel: React.ReactNode } {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [root, rootRef] = useState<HTMLElement | null>(null);
  const anchor = opened && !opened.atRoot && opened.opener.isConnected ? opened.opener : root;
  if (opened && !anchor) setOpened(null);
  const close = useCallback((): void => setOpened(null), []);
  const show = useCallback((opener: HTMLElement): void => setOpened({ opener, atRoot: false }), []);
  const toggle = useCallback((opener: HTMLElement): void => setOpened((was) => (was ? null : { opener, atRoot: false })), []);
  const offerRef = useCallback((element: HTMLElement | null) => {
    if (!element) return undefined;
    return () => setOpened((was) => (was?.opener === element ? { ...was, atRoot: true } : was));
  }, []);
  const open = opened !== null;
  const control = useMemo((): MusicPacksControl => ({ open, toggle, show, offerRef, rootRef }), [open, toggle, show, offerRef]);
  // Keyed, so the one panel stays itself, focus and folds kept, when the page around it changes.
  const panel = opened && anchor ? <MusicPacksPanel key="music-packs" library={library} anchor={anchor} opener={opened.opener} onClose={close} /> : null;
  return { control, panel };
}
