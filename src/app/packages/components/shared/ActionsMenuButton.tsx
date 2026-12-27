import React from 'react';
import { MoreHorizontal } from 'lucide-react';
import type { ContextMenuEntry } from '../../../react/components/context-menu/AtlasContextMenu';
import { Button } from '../primitives/button';
import { EntriesMenu } from './EntriesMenu';

interface ActionsMenuButtonProps {
  /** Tooltip and accessible name of the trigger. */
  label: string;
  entries: ContextMenuEntry[] | (() => ContextMenuEntry[]);
  className?: string;
  /** The trigger's glyph; the "more actions" dots unless the menu is about one thing. */
  icon?: React.ComponentType;
}

/** An icon button that opens its entries in an Atlas menu below it; a "more actions" button unless given an icon. */
export function ActionsMenuButton({ label, entries, className, icon: Icon = MoreHorizontal }: ActionsMenuButtonProps): React.ReactElement {
  return (
    <EntriesMenu label={label} entries={entries}>
      <Button variant="ghost" size="icon" className={className}>
        <Icon />
      </Button>
    </EntriesMenu>
  );
}
