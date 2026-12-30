import React, { useMemo } from 'react';
import { FileText, Plus, RotateCcw, X } from 'lucide-react';
import { t } from '../../../i18n';
import type { DraftArt, DraftStatblock, DraftToken } from '../../../scanJob/book/bookDraft';
import { Button, LabelTooltip } from '../../common/primitives';
import { usePageNumbers } from '../../read/PageNumbersContext';
import { CropToken, TokenArt } from './CropToken';
import { useArtSrc } from './useBookArt';

/** One thing a row can do, as an icon at its end. */
export interface RowAct {
  readonly label: string;
  readonly icon: 'note' | 'again' | 'on' | 'off';
  readonly run: () => void;
}

const ICONS = { note: FileText, again: RotateCcw, on: Plus, off: X } as const;

interface ImportRowProps {
  /** What it is known by, for its token to fly from here to what it opens (`SideStage`). */
  readonly item: string;
  readonly name: string;
  /** What pressing the row does, for who cannot see it. */
  readonly open: string;
  readonly onOpen: () => void;
  /** The pointer comes over the row, or leaves it. */
  readonly onPoint: (over: boolean) => void;
  /** Zero-based page it stands on, and the way there; `null` while that page is in view. */
  readonly page: number;
  readonly onPage: (() => void) | null;
  /** What is said beside its page. */
  readonly told: readonly string[];
  readonly art: React.ReactNode;
  readonly acts: readonly RowAct[];
  readonly top: number;
  readonly done: boolean;
}

/**
 * A statblock of the list: its art, its name over its page and what is told of it, and what can be done
 * with it at its end. The whole row opens it; its page alone leads there.
 */
export function ImportRow({ item, name, open, onOpen, onPoint, page, onPage, told, art, acts, top, done }: ImportRowProps): React.JSX.Element {
  const label = t('book.pageLabel', { page: usePageNumbers().label(page) });
  return (
    <div className="asi-import-row" data-item={item} onPointerEnter={() => onPoint(true)} onPointerLeave={() => onPoint(false)} data-done={done || undefined} style={{ transform: `translateY(${top}px)` }}>
      <button type="button" className="asi-import-row__open" aria-label={open} onClick={onOpen} />
      <span className="asi-import-row__art">{art}</span>
      <span className="asi-import-row__name">{name}</span>
      <span className="asi-import-row__told">
        <button type="button" className="asi-import-row__page" disabled={onPage === null} onClick={onPage ?? undefined}>{label}</button>
        {told.length > 0 && <span className="asi-import-row__said">{told.join(' · ')}</span>}
      </span>
      <span className="asi-import-row__acts">
        {acts.map(({ label: does, icon, run }) => {
          const Icon = ICONS[icon];
          return (
            <LabelTooltip key={icon} label={does}>
              <Button type="button" variant="ghost" size="icon" aria-label={does} onClick={run}><Icon aria-hidden /></Button>
            </LabelTooltip>
          );
        })}
      </span>
    </div>
  );
}

/** A statblock's art in its ring: its own, that of the token drawn for it, `made`, the picture of a token an import made without either, or an empty ring that asks for one where `onPick` is given. */
export function StatblockArt({ statblock, drawn, made, name, onPick }: { readonly statblock: DraftStatblock; readonly drawn: DraftToken | null; readonly made: string | null; readonly name: string; readonly onPick: (() => void) | null }): React.JSX.Element {
  const art = useMemo((): DraftArt | null => statblock.art ?? (made === null ? null : { kind: 'vault', path: made }), [statblock.art, made]);
  const src = useArtSrc(art);
  if (drawn && !statblock.art) return <CropToken token={drawn} label={name} />;
  if (src !== null || statblock.art) return <TokenArt>{src && <img src={src} alt="" draggable={false} decoding="async" />}</TokenArt>;
  const ring = <TokenArt />;
  if (!onPick) return ring;
  const pick = t('book.pickArt');
  return (
    <LabelTooltip label={pick}>
      <button type="button" className="asi-import-row__pick" aria-label={pick} onClick={onPick}>{ring}<Plus aria-hidden /></button>
    </LabelTooltip>
  );
}
