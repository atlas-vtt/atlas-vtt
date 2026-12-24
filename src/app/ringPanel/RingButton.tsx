import React from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '../packages/components/primitives/button';
import { portraitPictureUrl } from '../tokenLooks/portraitLook';
import type { ShownRing } from '../tokenLooks/shownLook';
import { t } from '../i18n';
import type { LibraryRing } from '../services/rings/RingLibrary';
import { MIXED, type Shared } from './ringPanelModel';

interface RingButtonProps {
  /** The ring shown (null: none), or `MIXED` where the tokens differ. */
  ring: Shared<LibraryRing | null>;
  colour?: string | null;
  /** Names the button for assistive technology ("Ring of Goblin"). */
  label: string;
  disabled?: boolean;
  /** Says what stands in place of a ring's name: "None selected" where the selection is empty. */
  emptyText?: string;
  /** Whether the panel it opens is open; left out where the button opens none (a card, whose ring the sidebar changes). */
  open?: boolean;
  onClick: (button: HTMLButtonElement) => void;
}

function Mini({ ring }: { ring: ShownRing }): React.JSX.Element | null {
  const url = portraitPictureUrl(ring.picture);
  return url ? <img className="atlas-ring-button__mini" src={url} alt="" draggable={false} /> : null;
}

/** The ring a token wears, as a button with its picture and name, which opens the ring panel or turns to it. */
export function RingButton({ ring, colour, label, disabled = false, emptyText, open, onClick }: RingButtonProps): React.JSX.Element {
  const name = emptyText ?? (ring === MIXED ? t('ringPanel.mixed') : ring ? ring.ring.name : t('ringPanel.noRing'));
  return (
    <Button
      variant="outline"
      className="atlas-ring-button"
      aria-label={`${label}: ${name}`}
      {...(open !== undefined && { 'aria-haspopup': 'dialog' as const, 'aria-expanded': open })}
      disabled={disabled}
      onClick={(event) => onClick(event.currentTarget)}
    >
      {emptyText === undefined && ring !== MIXED && (ring ? <Mini ring={ring.shown} /> : <span className="atlas-ring-button__none" aria-hidden />)}
      <span className="atlas-ring-button__name">{name}</span>
      {colour && <span className="atlas-ring-button__dot" style={{ background: colour }} aria-hidden />}
      {open !== undefined && <ChevronDown className="atlas-ring-button__chevron" aria-hidden />}
    </Button>
  );
}
