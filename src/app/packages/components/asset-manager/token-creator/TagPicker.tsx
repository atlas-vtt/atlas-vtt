import React, { useEffect, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, X } from 'lucide-react';
import { LabelTooltip } from '../../primitives/tooltip';
import { useExclusiveDropdown } from '../../primitives/useExclusiveDropdown';
import { portalHost } from '../../../../host/portalHost';
import { TagOptionList } from '../components/TagOptionList';
import { t } from '../../../../i18n';

interface TagPickerProps {
  available: string[];
  selected: string[];
  onToggle: (tag: string) => void;
  onCreate: (tag: string) => Promise<string>;
  disabled?: boolean;
}

/**
 * One field that opens the tags to search, choose and create. The chosen ones stand under it, last in their column, so
 * choosing one moves nothing else.
 */
export function TagPicker({ available, selected, onToggle, onCreate, disabled = false }: TagPickerProps): React.JSX.Element {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [failed, setFailed] = useState(false);
  const { isOpen, setIsOpen, onCloseAutoFocus } = useExclusiveDropdown();
  // Creating waits for the service; what is chosen by then decides whether the new tag is still to be added.
  const latest = useRef(selected);
  latest.current = selected;
  // Closed for good while it can take nothing: it would open by itself once a failed save lets it again.
  useEffect(() => { if (disabled) setIsOpen(false); }, [disabled, setIsOpen]);
  const tags = Array.from(new Set([...available, ...selected]), (name) => ({ id: name, name }));

  const create = async (name: string): Promise<boolean> => {
    setFailed(false);
    try {
      const created = await onCreate(name);
      if (!latest.current.includes(created)) onToggle(created);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };

  return (
    <div className="atlas-token-creator__field">
      <div className="atlas-token-creator__label">{t('creator.tags')}</div>
      <DropdownMenu.Root open={isOpen && !disabled} onOpenChange={(open) => { setFailed(false); setIsOpen(open); }} modal={false}>
        <DropdownMenu.Trigger asChild disabled={disabled}>
          <button ref={setTrigger} type="button" className="atlas-select-trigger">
            <span className="atlas-select-value">{t('creator.addTags')}</span>
            <ChevronDown aria-hidden="true" className="atlas-select-chevron" />
          </button>
        </DropdownMenu.Trigger>
        {/* Over the whole dialog, which clips what stands in it; inside its scope, where Atlas's styles apply. */}
        <DropdownMenu.Portal container={trigger?.closest<HTMLElement>('.atlas-vtt-plugin') ?? portalHost(trigger?.ownerDocument)}>
          <DropdownMenu.Content
            className="atlas-ctx-menu atlas-asset-tag-menu atlas-asset-tag-menu--field"
            role="dialog"
            // A dialog takes no orientation, which Radix gives its menus (axe aria-allowed-attr).
            aria-orientation={undefined}
            side="bottom"
            align="start"
            sideOffset={4}
            collisionPadding={8}
            onCloseAutoFocus={onCloseAutoFocus}
            onEscapeKeyDown={(event) => event.stopPropagation()}
          >
            <TagOptionList tags={tags} isChosen={(tag) => selected.includes(tag.name)} onToggle={(tag) => onToggle(tag.name)} onCreate={create} listLabel={t('creator.tags')} />
            {failed && <div className="atlas-asset-tag-menu__empty" role="alert">{t('creator.tagFailed')}</div>}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {selected.length > 0 && (
        <div className="atlas-token-creator__chips">
          {selected.map((tag) => (
            <LabelTooltip key={tag} label={t('creator.removeTag', { name: tag })}>
              <button type="button" className="atlas-token-creator__chip" disabled={disabled} onClick={() => onToggle(tag)}>
                <span>{tag}</span>
                <X aria-hidden="true" />
              </button>
            </LabelTooltip>
          ))}
        </div>
      )}
    </div>
  );
}
