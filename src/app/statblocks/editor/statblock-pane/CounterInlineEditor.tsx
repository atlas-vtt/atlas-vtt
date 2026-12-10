import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../../i18n';
import type { CountersBlock, TemplateField } from '../../model/templateTypes';
import { shownCounterRows, withCounterAdded } from '../../values/counterValues';
import { focusStaysIn } from './focusWithin';
import { writeCounters } from './counterWrites';
import { usePaneEdit } from './paneEditContext';

export function CounterInlineEditor({ block, field }: { block: CountersBlock; field: TemplateField }): React.JSX.Element {
  const pane = usePaneEdit();
  const root = useRef<HTMLSpanElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [max, setMax] = useState('1');
  const [invalid, setInvalid] = useState(false);
  const draft = useRef({ name, max });
  const finished = useRef(false);
  const paneRef = useRef(pane);
  paneRef.current = pane;

  const commit = async (): Promise<boolean> => {
    if (finished.current) return true;
    const text = draft.current.name.trim();
    const count = Number(draft.current.max);
    if (!text || !draft.current.max.trim() || !Number.isSafeInteger(count) || count < 1) {
      setInvalid(true);
      return false;
    }
    if (shownCounterRows(field, paneRef.current.readFresh(field).value) === null) {
      paneRef.current.announce(t('statblock.counterAddInvalid'));
      return false;
    }
    finished.current = true;
    await writeCounters(paneRef.current, field, (value) => withCounterAdded(field, value, text, count));
    return true;
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const [pending] = useState(() => async (): Promise<void> => { await commitRef.current(); });

  useLayoutEffect(() => { nameInput.current?.focus(); }, []);
  useEffect(() => () => {
    paneRef.current.releasePending(pending);
    if (draft.current.name.trim()) void commitRef.current();
  }, [pending]);

  const finish = (): void => {
    void commit().then((saved) => { if (saved) paneRef.current.leave(block.id); });
  };
  const cancel = (): void => {
    finished.current = true;
    pane.stop(true);
  };

  return (
    <span ref={root} className="atlas-sb-counter-editor" role="group" aria-label={t('statblock.counterAdd')}
      onFocus={() => pane.setPending(pending)}
      onBlur={(event) => {
        if (focusStaysIn(root.current, event.relatedTarget)) return;
        if (!draft.current.name.trim()) {
          finished.current = true;
          pane.leave(block.id);
        } else finish();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          finish();
        }
      }}>
      <label className="atlas-sb-counter-editor__name">
        <span>{t('statblock.counterName')}</span>
        <input ref={nameInput} className="atlas-sb-counter-editor__name-input" value={name} aria-invalid={invalid && !name.trim() ? true : undefined}
          onChange={(event) => { const value = event.currentTarget.value; draft.current.name = value; setName(value); }} />
        {invalid && !name.trim() && <span role="alert">{t('common.valueEmpty')}</span>}
      </label>
      <label className="atlas-sb-counter-editor__max">
        <span className="atlas-sb-counter-editor__max-label">{t('statblock.counterMaxLabel')}</span>
        <input type="number" className="atlas-sb-counter-editor__max-input" min={1} max={Number.MAX_SAFE_INTEGER} step={1} value={max}
          aria-invalid={invalid && (!max.trim() || !Number.isSafeInteger(Number(max)) || Number(max) < 1) ? true : undefined}
          onChange={(event) => { const value = event.currentTarget.value; draft.current.max = value; setMax(value); }} />
        {invalid && (!max.trim() || !Number.isSafeInteger(Number(max)) || Number(max) < 1)
          && <span role="alert">{t('statblock.counterMaxInvalid')}</span>}
      </label>
    </span>
  );
}
