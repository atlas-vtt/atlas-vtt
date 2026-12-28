import React, { useEffect, useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { t } from '../../i18n';
import { LabelTooltip } from '../../packages/components/primitives/tooltip';
import { partGroups, type UpdatePart } from '../parts/updateParts';
import { checkedText, groupHeading, versionLine } from './partText';
import { PartIcon } from './PartIcon';
import type { UpdatesSnapshot } from '../updatesStore';

interface Props {
  snapshot: UpdatesSnapshot;
  selected: string;
  onSelect: (part: UpdatePart) => void;
  onCheckAgain: () => void;
}

/** "Checked …" keeps telling the truth while the window stays open. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Tells an add-on of Atlas's makers from the community's, whatever either calls itself; the part's page says it in words. */
function OfficialBadge(): React.JSX.Element {
  const label = t('changelog.official');
  return <LabelTooltip label={label}>
    <span className="atlas-updates__official" role="img" aria-label={label}><BadgeCheck aria-hidden="true" /></span>
  </LabelTooltip>;
}

/** Every part by group, and at its foot when the last look was, with Check again. */
export function UpdatesSidebar({ snapshot, selected, onSelect, onCheckAgain }: Props): React.JSX.Element {
  const now = useMinute();
  return <aside className="atlas-updates__side" aria-labelledby="atlas-updates-heading">
    <h2 id="atlas-updates-heading" className="atlas-updates__heading">{t('changelog.updates')}</h2>
    <div className="atlas-updates__list">
      {partGroups(snapshot.parts).map((group) => <section key={group.status} className="atlas-updates__group" aria-label={groupHeading(group.status)}>
        <p className="atlas-updates__group-heading" aria-hidden="true">{groupHeading(group.status)}</p>
        {group.parts.map((part) => <button key={part.id} type="button" className="atlas-updates__entry"
          aria-current={part.id === selected} onClick={() => onSelect(part)}>
          <PartIcon part={part} />
          <span className="atlas-updates__entry-text">
            <span className="atlas-updates__entry-title">
              <span className="atlas-updates__entry-name">{part.name}</span>
              {part.maker?.official && <OfficialBadge />}
            </span>
            <span className="atlas-updates__entry-version">{versionLine(part)}</span>
          </span>
        </button>)}
      </section>)}
    </div>
    <div className="atlas-updates__check">
      <span className="atlas-updates__checked" aria-live="polite">{checkedText(snapshot.checking, snapshot.checkedAt, now)}</span>
      <button type="button" className="atlas-updates__check-again" disabled={snapshot.checking} onClick={onCheckAgain}>{t('changelog.checkAgain')}</button>
    </div>
  </aside>;
}
