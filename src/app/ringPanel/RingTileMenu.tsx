import React from 'react';
import { createPortal } from 'react-dom';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { renderEntries, type ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import { portalHost } from '../host/portalHost';

export interface OpenTileMenu {
  readonly entries: ContextMenuEntry[];
  readonly at: { readonly x: number; readonly y: number };
  /** The tile it opened for, which takes focus back. */
  readonly tile: HTMLElement;
}

/**
 * A ring's right-click menu. Its own Radix menu rather than the view's: the panel stands over dialogs
 * ($z-atlas-modal), so the menu has to stand over the panel (`.atlas-ring-menu`). The point it hangs from
 * lies in the portal host, outside the panel: inside it, the panel's own box placed it.
 */
export function RingTileMenu({ menu, onClose }: { menu: OpenTileMenu | null; onClose: () => void }): React.JSX.Element | null {
  if (!menu) return null;
  const host = portalHost(menu.tile.ownerDocument);
  return createPortal(
    <DropdownMenu.Root open onOpenChange={(open) => { if (!open) onClose(); }} modal={false}>
      <DropdownMenu.Trigger asChild>
        <div className="atlas-ring-menu__anchor" style={{ left: menu.at.x, top: menu.at.y }} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={host}>
        <DropdownMenu.Content
          className="atlas-ctx-menu atlas-ring-menu"
          side="right"
          align="start"
          sideOffset={2}
          collisionPadding={8}
          onContextMenu={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.stopPropagation()}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Only where nothing else took it: a question or a name to type that a row opened, or another ring's menu
            // right-clicked while this one was open, keeps it.
            const { activeElement, body } = menu.tile.ownerDocument;
            if (menu.tile.isConnected && (!activeElement || activeElement === body)) menu.tile.focus({ preventScroll: true });
          }}
        >
          {renderEntries(menu.entries, onClose)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>,
    host,
  );
}
