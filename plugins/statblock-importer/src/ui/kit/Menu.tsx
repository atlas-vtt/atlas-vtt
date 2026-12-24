import React, { useState } from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import { LabelTooltip } from './tooltip';

export type MenuEntry =
  | { readonly kind: 'item'; readonly id: string; readonly label: string; readonly checked?: boolean; readonly onSelect: () => void }
  | { readonly kind: 'separator'; readonly id: string };

interface ActionMenuProps {
  readonly label: string;
  readonly entries: readonly MenuEntry[];
  readonly portal: HTMLElement | null;
  readonly align?: 'start' | 'center' | 'end';
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  readonly children: React.ReactElement;
}

/**
 * Atlas-styled dropdown menu replacing native OS/Obsidian menus for reader controls.
 * Renders into `portal` (matching Atlas's `.atlas-ctx-menu` styling) so it works in both main and popout windows.
 */
export function ActionMenu({ label, entries, portal, align = 'start', side = 'bottom', children }: ActionMenuProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenuPrimitive.Root open={open} onOpenChange={setOpen} modal={false}>
      <LabelTooltip label={label} shown={!open}>
        <DropdownMenuPrimitive.Trigger asChild>{children}</DropdownMenuPrimitive.Trigger>
      </LabelTooltip>
      <DropdownMenuPrimitive.Portal container={portal ?? undefined}>
        <DropdownMenuPrimitive.Content
          className="asi-ctx-menu"
          align={align}
          side={side}
          sideOffset={6}
          collisionPadding={8}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {entries.map((entry) => {
            if (entry.kind === 'separator') return <DropdownMenuPrimitive.Separator key={entry.id} className="asi-ctx-separator" />;
            if (entry.checked !== undefined) {
              return (
                <DropdownMenuPrimitive.CheckboxItem
                  key={entry.id}
                  className="asi-ctx-item"
                  checked={entry.checked}
                  onSelect={() => entry.onSelect()}
                >
                  <span className="asi-ctx-item__label">{entry.label}</span>
                  <span className="asi-ctx-item__check" data-state={entry.checked ? 'checked' : 'unchecked'} aria-hidden="true">
                    <Check />
                  </span>
                </DropdownMenuPrimitive.CheckboxItem>
              );
            }
            return (
              <DropdownMenuPrimitive.Item key={entry.id} className="asi-ctx-item" onSelect={() => entry.onSelect()}>
                <span className="asi-ctx-item__label">{entry.label}</span>
              </DropdownMenuPrimitive.Item>
            );
          })}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
