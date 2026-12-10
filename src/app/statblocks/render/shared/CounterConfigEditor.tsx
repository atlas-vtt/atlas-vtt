import React, { useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../../i18n';
import type { ShownCounter } from './CountersGrid';

export interface CounterDetails {
  name: string;
  max: number;
}

interface CounterConfigEditorProps extends ShownCounter {
  onCommit: (index: number, details: CounterDetails) => void;
  onClose: () => void;
  onInvalid: (invalid: { name: boolean; max: boolean }) => void;
  editorRef: React.RefObject<HTMLSpanElement | null>;
  discarding: React.RefObject<boolean>;
}

export function CounterConfigEditor({ row, index, onCommit, onClose, onInvalid, editorRef, discarding }: CounterConfigEditorProps): React.JSX.Element {
  const nameInput = useRef<HTMLInputElement>(null);
  const maxInput = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const [name, setName] = useState(row.name);
  const [max, setMax] = useState(String(row.max));
  const [invalidName, setInvalidName] = useState(false);
  const [invalidMax, setInvalidMax] = useState(false);

  useLayoutEffect(() => {
    nameInput.current?.focus({ preventScroll: true });
  }, []);

  const finish = (): void => {
    if (!cancelled.current && !discarding.current) {
      const count = maxInput.current?.valueAsNumber;
      const badName = !name.trim() && name !== row.name;
      const badMax = !maxInput.current?.validity.valid || count === undefined || !Number.isSafeInteger(count);
      if (badName || badMax || count === undefined) onInvalid({ name: badName, max: badMax });
      else if (name !== row.name || count !== row.max) onCommit(index, { name, max: count });
    }
    onClose();
  };

  return (
    <span ref={editorRef} className="atlas-sb-counter-editor"
      onBlur={(event) => {
        if (discarding.current) return;
        if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) return;
        if (event.relatedTarget && event.currentTarget.parentElement?.querySelector('.atlas-sb-counter__delete') === event.relatedTarget) return;
        finish();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || event.key === 'Enter') {
          event.preventDefault();
          cancelled.current = event.key === 'Escape';
          event.currentTarget.querySelector<HTMLInputElement>('input:focus')?.blur();
        }
      }}>
      <label className="atlas-sb-counter-editor__name">
        <span>{t('statblock.counterName')}</span>
        <input ref={nameInput} className="atlas-sb-counter-editor__name-input" value={name} aria-invalid={invalidName || undefined}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setName(value);
            setInvalidName(!value.trim() && value !== row.name);
          }} />
      </label>
      <label className="atlas-sb-counter-editor__max">
        <span>{t('statblock.counterMaxLabel')}</span>
        <input ref={maxInput} type="number" className="atlas-sb-counter-editor__max-input" required min={1}
          max={Number.MAX_SAFE_INTEGER} step={1} value={max}
          aria-label={t('statblock.counterMax', { name: row.name })} aria-invalid={invalidMax || undefined}
          onChange={(event) => {
            setMax(event.currentTarget.value);
            setInvalidMax(!event.currentTarget.validity.valid || !Number.isSafeInteger(event.currentTarget.valueAsNumber));
          }} />
      </label>
    </span>
  );
}
