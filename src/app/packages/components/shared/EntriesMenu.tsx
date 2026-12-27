import React, { useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { renderEntries, type ContextMenuEntry } from '../../../react/components/context-menu/AtlasContextMenu';
import { LabelTooltip } from '../primitives/tooltip';
import { useExclusiveDropdown } from '../primitives/useExclusiveDropdown';
import { portalHost } from '../../../host/portalHost';

interface EntriesMenuProps {
  /** Tooltip and accessible name of the button; none for a button that says its name itself. */
  label?: string;
  /** What the menu offers; a function is asked as the menu opens, and its answer stands until it closes. */
  entries: ContextMenuEntry[] | (() => ContextMenuEntry[]);
  align?: 'start' | 'end';
  /** The button that opens it. */
  children: React.ReactElement;
}

function Entries({ entries, onClose, container }: { readonly entries: EntriesMenuProps['entries']; readonly onClose: () => void; readonly container: HTMLElement }): React.ReactElement {
  // Held while the menu is open: a row that came or went would put another under the pointer or the focus.
  const [asked] = useState(() => (typeof entries === 'function' ? entries() : null));
  return <>{renderEntries(asked ?? (typeof entries === 'function' ? entries() : entries), onClose, { container })}</>;
}

/** An Atlas menu below the button it is given. */
export function EntriesMenu({ label, entries, align = 'end', children }: EntriesMenuProps): React.ReactElement {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const { isOpen, setIsOpen, onCloseAutoFocus } = useExclusiveDropdown();
  const button = <DropdownMenu.Trigger ref={setTrigger} asChild>{children}</DropdownMenu.Trigger>;

  const container = trigger?.closest<HTMLElement>('[role="dialog"], .modal') ?? portalHost(trigger?.ownerDocument);

  return (
    <DropdownMenu.Root open={isOpen} onOpenChange={setIsOpen} modal={false}>
      {label === undefined ? button : <LabelTooltip label={label}>{button}</LabelTooltip>}
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content
          className="atlas-ctx-menu atlas-ctx-menu--dropdown"
          side="bottom"
          align={align}
          sideOffset={4}
          collisionPadding={8}
          onCloseAutoFocus={(event) => {
            onCloseAutoFocus(event);
            // An entry that moved focus on (an input it opened) keeps it; the trigger takes it back only from nowhere.
            const focused = trigger?.ownerDocument.activeElement;
            if (focused && focused !== focused.ownerDocument.body && focused !== trigger && !focused.closest('[role="menu"]')) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <Entries entries={entries} onClose={() => setIsOpen(false)} container={container} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
