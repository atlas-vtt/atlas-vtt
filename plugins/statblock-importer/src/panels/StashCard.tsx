import React from 'react';
import { motion } from 'framer-motion';
import { BookOpen } from 'lucide-react';
import { t } from '../i18n';
import { CloseButton } from '../ui/common/primitives';
import type { PanelRecord } from './panelPlace';
import { CARD, FAN_SPRING, HEAP, PEEK_SPRING, type CardTarget } from './stashFan';

interface StashCardProps {
  readonly panel: PanelRecord;
  readonly target: CardTarget;
  /** Snaps out fast while the heap is hovered; opens and closes as a column otherwise. */
  readonly peeking: boolean;
  /** Takes presses: the column is open. */
  readonly interactive: boolean;
  /** Newly stashed onto a heap: it drops onto the books there. */
  readonly arriving: boolean;
  readonly reduced: boolean;
  readonly depth: number;
  readonly onShow: () => void;
  readonly onClose: () => void;
}

/**
 * One stashed panel's book, on the heap or in the open column; open, it names its panel and can close it. A book its
 * flight brings stands in its place at once, hidden until the flight lands there.
 */
export function StashCard({ panel, target, peeking, interactive, arriving, reduced, depth, onShow, onClose }: StashCardProps): React.JSX.Element {
  const name = panel.label;
  return (
    <motion.div
      className="asi-stash__card"
      data-panel={panel.id}
      data-open={interactive || undefined}
      data-landing={panel.flight === 'landing' || undefined}
      initial={arriving && panel.flight !== 'landing' ? { x: target.x, y: target.y - 14, rotate: -3, scale: target.scale * 1.08, opacity: 0 } : false}
      animate={{ x: target.x, y: target.y, rotate: target.rotate, scale: target.scale, opacity: target.opacity }}
      transition={reduced ? { duration: 0 } : peeking ? PEEK_SPRING : FAN_SPRING}
      style={{
        left: (HEAP.width - CARD.width) / 2,
        bottom: (HEAP.height - CARD.height) / 2,
        width: CARD.width,
        height: CARD.height,
        zIndex: depth,
      }}
      inert={!interactive}
    >
      <button type="button" className="asi-stash__face" aria-label={name} aria-description={t('panel.showStashed')} onClick={onShow}>
        {panel.cover
          ? <img className="asi-stash__picture" src={panel.cover} alt="" draggable={false} />
          : <span className="asi-stash__icon"><BookOpen aria-hidden="true" /></span>}
        <span className="asi-stash__label" aria-hidden="true">{name}</span>
      </button>
      <CloseButton className="asi-stash__close" aria-label={t('panel.closeNamed', { name })} onClick={onClose} />
    </motion.div>
  );
}
