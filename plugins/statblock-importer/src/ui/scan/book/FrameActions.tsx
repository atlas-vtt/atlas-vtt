import React from 'react';
import { Crop, Plus, Trash2 } from 'lucide-react';
import { t } from '../../../i18n';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { Button, LabelTooltip } from '../../common/primitives';
import { BackgroundButton, TouchUpButton } from '../../cut/CutButtons';
import { cropOf, type CutOwner } from '../../cut/cutStage';
import { useBookSession } from '../../panel/PanelContext';
import { useExtraction, useTeaches } from '../useExtraction';
import { useBookView } from './BookContext';
import { WhyButton } from './WhyButton';

/** Below this share of its page's height a frame leaves no room under it: what can be done with it stands inside its lower edge. */
const LOW = 0.92;
/** A frame whose middle is nearer to a side of its page than this share of the page's width stands at that side, as one set in columns does. */
const ASIDE = 0.4;

/**
 * What can be done with the picked statblock, under its frame: add a part it goes on in, crop its art from the page,
 * keep or remove that art's background and touch its figure up, remove it. `low` and `across`: where on its page the frame ends, and where its middle is, each from 0 to 1.
 */
export function FrameActions({ statblock, name, low, across }: { statblock: DraftStatblock; name: string; low: number; across: number }): React.JSX.Element {
  const { frames } = useExtraction();
  const teaches = useTeaches();
  const { dispatch } = useBookView();
  const { id } = statblock;
  const { figures } = useBookSession();
  const owner: CutOwner = { kind: 'art', statblockId: id };
  const crop = cropOf({ tokens: [], statblocks: [statblock] }, owner);
  const [art, remove] = [t('book.pickArt'), t('book.box.remove')];
  const side = across < ASIDE ? 'left' : across > 1 - ASIDE ? 'right' : undefined;
  return (
    <div className="asi-book-box__actions" role="group" aria-label={name} data-inside={low > LOW || undefined} data-side={side}>
      <WhyButton variant="ghost" size="sm" why={teaches ? null : t('book.box.partLater')} onClick={() => dispatch({ type: 'addBox', partOf: id })}>
        <Plus aria-hidden />{t('book.box.addPart')}
      </WhyButton>
      <LabelTooltip label={art}>
        <Button type="button" variant="ghost" size="icon" aria-label={art} onClick={() => dispatch({ type: 'pickArt', statblockId: id })}><Crop aria-hidden /></Button>
      </LabelTooltip>
      {figures && <BackgroundButton owner={owner} crop={crop} />}
      {figures && <TouchUpButton owner={owner} crop={crop} />}
      <LabelTooltip label={remove}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={remove}
          onClick={() => {
            frames.remove(id);
            dispatch({ type: 'boxed', id: null });
          }}
        >
          <Trash2 aria-hidden />
        </Button>
      </LabelTooltip>
    </div>
  );
}
