import React, { useMemo, useRef, useState } from 'react';
import type { App } from 'obsidian';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { t } from '../i18n';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import { TokenPortrait } from '../packages/components/shared/TokenPortrait';
import { ringsInRow } from '../ringPanel/recentRings';
import { RingPanel } from '../ringPanel/RingPanel';
import { RingPopover } from '../ringPanel/RingPopover';
import { useDefaultRing, useRingLibrary } from '../ringPanel/useRingLibrary';
import type { LibraryRing } from '../services/rings/RingLibrary';
import type { PortraitLook } from '../tokenLooks/portraitLayout';
import { portraitPictureUrl } from '../tokenLooks/portraitLook';
import type { ShownRing } from '../tokenLooks/shownLook';
import { EASE_OUT_CONTROL_POINTS } from '../utils/motion';
import './token-ring-row.scss';

/** A ring chosen glides to the front while the others make room; one that was not in the row grows in there. */
const GLIDE = { layout: { duration: 0.32, ease: EASE_OUT_CONTROL_POINTS }, duration: 0.2, ease: EASE_OUT_CONTROL_POINTS };
const ENTERS = { initial: { opacity: 0, scale: 0.8 }, animate: { opacity: 1, scale: 1 } };

const NO_RING_KEY = 'none';
const keyOf = (ring: LibraryRing | null): string => ring?.ring.id ?? NO_RING_KEY;

/** A ring by itself, on no token. */
const bareRing = (ring: ShownRing | null): PortraitLook => ({
  shown: { ring, colour: null, background: null, art: { picture: null, scale: 1, x: 0, y: 0 }, over: null, depth: false, effects: [] },
  pictureUrl: portraitPictureUrl,
});

function RingFigure({ ring }: { ring: LibraryRing | null }): React.JSX.Element {
  const look = useMemo(() => bareRing(ring?.shown ?? null), [ring]);
  if (!ring) return <span className="atlas-ring-button__none" aria-hidden />;
  return <TokenPortrait src={null} look={look} alt="" moving />;
}

/** The ring an arrow, Home or End key moves to, round the ends; null for any other key. */
function placeAfterKey(key: string, at: number, count: number): number | null {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (at + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (at + count - 1) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/**
 * The default ring, which every token without a ring of its own wears, among the rings on one line: the last chosen
 * first, then those that come with Atlas. The button at the end opens the ring panel, with every ring and the import.
 */
export function TokenRingRow({ app }: { app: App }): React.JSX.Element {
  const defaultRing = useDefaultRing(app);
  const library = useRingLibrary(app);
  const rings = useMemo(() => ringsInRow(defaultRing.id, defaultRing.recent, library), [defaultRing.id, defaultRing.recent, library]);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const line = useRef<HTMLDivElement>(null);
  const chosen = rings[0] ?? null;
  const order = rings.map(keyOf).join();

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const options = [...(line.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
    const next = placeAfterKey(event.key, options.indexOf(event.target as HTMLElement), options.length);
    if (next === null) return;
    event.preventDefault();
    // The welcome wizard pages with the same arrows. Here they only move focus: a choice moves its ring to the front.
    event.stopPropagation();
    options[next]?.focus();
  };

  return (
    <MotionConfig reducedMotion="user" transition={GLIDE}>
      <div className="atlas-ring-row">
        <div ref={line} className="atlas-ring-row__rings" role="radiogroup" aria-label={t('ringPanel.defaultRing')} onKeyDown={onKeyDown}>
          <AnimatePresence initial={false}>
            {rings.map((ring) => {
              const name = ring ? ring.ring.name : t('ringPanel.noRing');
              const active = ring === chosen;
              return (
                <motion.div key={keyOf(ring)} layout="position" layoutDependency={order} {...ENTERS} className={`atlas-ring-row__slot${active ? ' atlas-active' : ''}`}>
                  <LabelTooltip label={name}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={name}
                      tabIndex={active ? 0 : -1}
                      className="atlas-ring-row__option atlas-ring-row__ring"
                      onClick={() => defaultRing.set(ring?.ring.id ?? null)}
                    >
                      <RingFigure ring={ring} />
                    </button>
                  </LabelTooltip>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
        <motion.div layout="position" layoutDependency={order} className="atlas-ring-row__slot">
          <LabelTooltip label={t('ringPanel.moreRings')}>
            <button
              type="button"
              className="atlas-ring-row__option atlas-ring-row__more"
              aria-label={t('ringPanel.moreRings')}
              aria-haspopup="dialog"
              aria-expanded={anchor !== null}
              onClick={(event) => {
                const button = event.currentTarget;
                setAnchor((open) => (open ? null : button));
              }}
            >
              <Plus aria-hidden />
            </button>
          </LabelTooltip>
        </motion.div>
      </div>
      {anchor && (
        <RingPopover anchor={anchor} clearOfLine onClose={() => setAnchor(null)} label={t('ringPanel.defaultRing')}>
          <RingPanel
            app={app}
            part="rings"
            values={[{ ring: chosen?.ring.id ?? null, colour: null, background: undefined, over: false, depth: false }]}
            look={bareRing(chosen?.shown ?? null)}
            art={null}
            onChange={(change) => { if ('ring' in change) defaultRing.set(change.ring); }}
          />
        </RingPopover>
      )}
    </MotionConfig>
  );
}
