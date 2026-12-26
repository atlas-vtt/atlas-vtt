import React from 'react';
import { t } from '../../i18n';
import { Button } from '../../packages/components/primitives/button';
import type { FetchedState } from '../notes/fetchedNotes';
import type { UpdatePart } from '../parts/updateParts';
import { PartIcon } from './PartIcon';
import { PartNotes } from './PartNotes';
import { makerText, versionLine } from './partText';

interface Props {
  part: UpdatePart;
  /** Only Atlas: no sidebar, and the window names what it shows. */
  solo: boolean;
  fetched: FetchedState | undefined;
  onInstall: (part: UpdatePart) => void;
  onUpdateAtlas: () => void;
}

function ActionBar({ part, onInstall, onUpdateAtlas }: Omit<Props, 'solo' | 'fetched'>): React.JSX.Element | null {
  if (part.status === 'waiting' && part.published) {
    return <div className="atlas-updates__action">
      <span className="atlas-updates__action-text">{t('changelog.ready', { version: part.published })}</span>
      <Button size="sm" onClick={() => onInstall(part)}>{t('changelog.install')}</Button>
    </div>;
  }
  if (part.status === 'needsAtlas') {
    return <div className="atlas-updates__action">
      <span className="atlas-updates__action-text">{t('changelog.needsAtlas', { name: part.name })}</span>
      <Button size="sm" onClick={onUpdateAtlas}>{t('changelog.updateAtlas')}</Button>
    </div>;
  }
  return null;
}

/** The chosen part: its name and versions, what to do about it, and its notes. */
export function PartPage({ part, solo, fetched, onInstall, onUpdateAtlas }: Props): React.JSX.Element {
  const maker = makerText(part);
  const meta = maker ? `${versionLine(part)} · ${maker}` : versionLine(part);
  return <>
    <header className="atlas-updates__header">
      <PartIcon part={part} large />
      <div className="atlas-updates__title">
        <h3>{solo ? t('changelog.whatsNewInAtlas') : part.name}</h3>
        <p>{meta}</p>
      </div>
    </header>
    {/* A new key per part: its scroll position and Earlier versions start afresh. */}
    <div className="atlas-updates__body" key={part.id}>
      <ActionBar part={part} onInstall={onInstall} onUpdateAtlas={onUpdateAtlas} />
      <PartNotes part={part} fetched={fetched} />
    </div>
  </>;
}
