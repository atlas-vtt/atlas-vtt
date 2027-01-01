import React from 'react';
import { Brush, Image, Scissors } from 'lucide-react';
import { t } from '../../i18n';
import type { Crop } from '../../scanJob/book/bookDraft';
import { usePageCount } from '../panel/PanelContext';
import { useBookView } from '../scan/book/BookContext';
import { WhyButton } from '../scan/book/WhyButton';
import { shownPages } from '../read/pageView';
import { doneTouching, touch, type CutOwner } from './cutStage';
import { useBackground } from './useCut';

interface CutButtonProps {
  readonly owner: CutOwner;
  /** The square as it is now; `null` for art that is no square of a page. */
  readonly crop: Crop | null;
  readonly className?: string;
  /** With its name beside its icon, where there is room for it. */
  readonly named?: boolean;
}

/** A press here is the button's: it starts no square and moves none. */
const own = (event: React.PointerEvent): void => event.stopPropagation();

/** Takes the square's figure up to touch it up over its page, which the view turns to. */
export function TouchUpButton({ owner, crop, className, named = false }: CutButtonProps): React.JSX.Element {
  const { stage, viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  const why = crop === null ? t('cut.artFromPage') : crop.cut ? null : t('cut.backgroundFirst');
  return (
    <WhyButton
      variant="ghost"
      size={named ? 'sm' : 'icon'}
      className={className}
      label={named ? undefined : t('cut.touchUp')}
      why={why}
      onPointerDown={own}
      onClick={() => {
        if (!crop) return;
        // The way back from a close-up on other pages is none here.
        if (!shownPages(viewer, pageCount).includes(crop.page)) doneTouching(stage, true);
        dispatch({ type: 'goto', page: crop.page, pageCount });
        touch(stage, owner);
      }}
    >
      <Brush aria-hidden />{named && <span>{t('cut.touchUp')}</span>}
    </WhyButton>
  );
}

/** Removes the square's background, or turns it back on; it says what a press does. */
export function BackgroundButton({ owner, crop, className, named = false }: CutButtonProps): React.JSX.Element {
  const change = useBackground(owner);
  const removed = crop?.cut !== undefined;
  const does = t(removed ? 'cut.keepBackground' : 'cut.removeBackground');
  return (
    <WhyButton variant="ghost" size={named ? 'sm' : 'icon'} className={className} label={named ? undefined : does} why={crop === null ? t('cut.artFromPage') : null} onPointerDown={own} onClick={() => change(!removed)}>
      {removed ? <Image aria-hidden /> : <Scissors aria-hidden />}
      {named && <span>{does}</span>}
    </WhyButton>
  );
}
