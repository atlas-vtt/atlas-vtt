import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CollectionSummary } from '../../atlas/atlasLibrary';
import { t } from '../../i18n';
import { Button, Select } from '../common/primitives';
import { placeOf, type AnchorPlace } from '../show/AreaLayer';
import type { QuarterTurns } from '../show/captureImage';
import { MapPreview } from './MapPreview';

export interface MapConfirmProps {
  readonly name: string;
  readonly onNameChange: (name: string) => void;
  readonly collections: readonly CollectionSummary[];
  readonly collectionId: string;
  readonly onCollectionChange: (id: string) => void;
  readonly preview: OffscreenCanvas | null;
  readonly previewLoading?: boolean;
  readonly rotation: QuarterTurns;
  readonly onRotate: (step: 1 | -1) => void;
  readonly busy: 'map' | 'scene' | null;
  readonly canSave?: boolean;
  readonly onSave: (createScene: boolean) => void;
  readonly onCancel: () => void;
}

/**
 * Compact confirmation popover anchored to a map selection box: lets the GM review/edit the default map name, pick the
 * target Atlas collection, and press Enter (or click) to add the map or add the map and create a scene.
 */
export function MapConfirm({
  name,
  onNameChange,
  collections,
  collectionId,
  onCollectionChange,
  preview,
  previewLoading = false,
  rotation,
  onRotate,
  busy,
  canSave = true,
  onSave,
  onCancel,
}: MapConfirmProps): React.JSX.Element {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const collectionLabelId = useId();
  const [at, setAt] = useState<{ place: AnchorPlace; shift: number }>({ place: 'below', shift: 0 });
  const options = useMemo(() => collections.map((collection) => ({ value: collection.id, label: collection.name })), [collections]);
  const disabled = busy !== null || !canSave || name.trim() === '' || collectionId === '';

  useEffect(() => {
    const field = input.current;
    if (!field || busy !== null) return;
    field.focus({ preventScroll: true });
    field.select();
  }, [busy]);

  useLayoutEffect(() => {
    const own = form.current;
    const box = own?.parentElement;
    const container = own?.closest('.asi-book-spread') ?? own?.closest('.asi-reader-page') ?? own?.closest('.asi-map-layer');
    if (!own || !box || !container) return;
    const next = placeOf(own.getBoundingClientRect(), box.getBoundingClientRect(), container.getBoundingClientRect());
    setAt((now) => (now.place === next.place && Math.abs(now.shift - next.shift) < 0.5 ? now : next));
  });

  return (
    <form
      ref={form}
      className="asi-map-confirm"
      data-place={at.place}
      style={{ '--asi-show-shift': `${at.shift}px` } as React.CSSProperties}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        if (busy === null) onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) onSave(false);
      }}
    >
      <MapPreview source={preview} loading={previewLoading} rotation={rotation} disabled={busy !== null} onRotate={onRotate} />
      <input
        ref={input}
        type="text"
        className="asi-input asi-map-confirm__name"
        aria-label={t('reader.map.nameLabel')}
        value={name}
        disabled={busy !== null}
        onChange={(event) => onNameChange(event.target.value)}
      />
      {options.length > 0 ? (
        <div className="asi-map-confirm__row">
          <span className="asi-visually-hidden" id={collectionLabelId}>{t('reader.map.collection')}</span>
          <Select value={collectionId} options={options} labelledBy={collectionLabelId} disabled={busy !== null} onChange={onCollectionChange} />
        </div>
      ) : (
        <span className="asi-muted asi-map-confirm__empty">{t('reader.map.noCollection')}</span>
      )}
      <div className="asi-map-confirm__actions">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="asi-map-confirm__scene"
          disabled={disabled}
          aria-busy={busy === 'scene' || undefined}
          onClick={() => onSave(true)}
        >
          {t('reader.map.addAndScene')}
        </Button>
        <Button
          type="submit"
          variant="default"
          size="sm"
          className="asi-map-confirm__submit"
          disabled={disabled}
          aria-busy={busy === 'map' || undefined}
        >
          {t('reader.map.add')}
        </Button>
      </div>
    </form>
  );
}
