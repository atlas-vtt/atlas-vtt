import React, { useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { cn } from '../../../../../utils/cn';
import { PreviewGrid, PreviewGridSkeleton } from './PreviewGrid';
import type { useTokenPreviews } from './useTokenPreviews';
import type { CreatorMode } from './types';
import { t, tPointer } from '../../../../i18n';

interface CreatorPreviewPaneProps {
  mode: CreatorMode;
  previews: ReturnType<typeof useTokenPreviews>;
  /** The formats it takes, named where nothing is added yet. */
  formats: string;
  /** The cards can be taken out of the creator. */
  removes: boolean;
  /** An edited token's one card has the pane to itself. */
  alone?: boolean;
  /** Saving: the previews stay in view and take no input. */
  inert: boolean;
  /** Which previews are still to be saved is not known yet: none is shown until it is. */
  settling: boolean;
}

/** The creator's previews, or what to add while it holds none. */
export function CreatorPreviewPane({ mode, previews, formats, removes, alone = false, inert, settling }: CreatorPreviewPaneProps): React.JSX.Element {
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const count = previews.previews.length;
  return (
    <div ref={setPane} className={cn('atlas-token-creator__previews', count === 0 && !settling && 'atlas-empty')} inert={inert}>
      {settling ? <PreviewGridSkeleton mode={mode} pane={pane} /> : count === 0 ? (
        <div className="atlas-token-creator__empty">
          <div className="atlas-token-creator__empty-icon"><ImageIcon /></div>
          <h3>{t(`creator.${mode}.none`)}</h3>
          <p>{tPointer('creator.emptyHint')}</p>
          <p className="atlas-token-creator__formats">{formats}</p>
        </div>
      ) : (
        <PreviewGrid
          previews={previews.previews}
          mode={mode}
          scrollElement={pane}
          onChange={previews.update}
          onToggleSelected={previews.toggleSelected}
          onRemove={removes ? previews.remove : undefined}
          alone={alone}
        />
      )}
    </div>
  );
}
