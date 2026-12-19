import React, { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import type { AtlasSource } from '../../atlas/atlas';
import type { GameSystem } from '../../atlas/gameSystems';
import { ANOTHER_SYSTEM, readInto, type SystemChoice } from '../../extract/bookSystem';
import { t } from '../../i18n';
import type { FitTemplate } from '../../scanJob/templateFit';
import { Select, type SelectOption } from '../common/primitives';

/** The statblock templates, read once the caller shows; `null` until they are. */
export function useTemplates(atlas: AtlasSource): readonly FitTemplate[] | null {
  const [templates, setTemplates] = useState<readonly FitTemplate[] | null>(null);
  useEffect(() => {
    let live = true;
    atlas.templates().then((read) => {
      if (live) setTemplates(read);
    }, (error: unknown) => {
      console.error('[Atlas Statblock Importer] The templates could not be read', error);
      if (live) setTemplates([]);
    });
    return () => {
      live = false;
    };
  }, [atlas]);
  return templates;
}

/** Atlas's game systems as it comes and goes; `null` while it is away or names none (before API 0.3). */
export function useSystems(atlas: AtlasSource): readonly GameSystem[] | null {
  const snapshot = useSyncExternalStore(atlas.subscribe, atlas.getSnapshot);
  return useMemo(() => snapshot?.systems?.() ?? null, [snapshot]);
}

const ANOTHER = 'another';

/** The select's value for a choice: no template or system id takes the place of another's. */
function valueOf(choice: SystemChoice): string {
  if (choice.kind === 'system') return `system:${choice.systemId}`;
  return choice.kind === 'template' ? `template:${choice.templateId}` : ANOTHER;
}

function choiceOf(value: string): SystemChoice {
  if (value.startsWith('system:')) return { kind: 'system', systemId: value.slice('system:'.length) };
  if (value.startsWith('template:')) return { kind: 'template', templateId: value.slice('template:'.length) };
  return ANOTHER_SYSTEM;
}

/** The templates a book may be read into alone: the user's own beside Atlas's systems; every one from an Atlas that names no systems. */
export function offeredTemplates(systems: readonly GameSystem[] | null, templates: readonly FitTemplate[]): readonly FitTemplate[] {
  return systems ? templates.filter((template) => !template.builtIn) : templates;
}

/**
 * Atlas's game systems, then the user's own templates, then another system; from an Atlas that names no systems, every
 * template, as the choice was before Atlas named them.
 */
function optionsOf(systems: readonly GameSystem[] | null, templates: readonly FitTemplate[]): SelectOption<string>[] {
  const own = t('reader.findStart.yourTemplates');
  const ofTemplates = offeredTemplates(systems, templates).map((template) => ({ value: valueOf({ kind: 'template', templateId: template.id }), label: template.name, ...(systems ? { group: own } : {}) }));
  const group = t('reader.findStart.systems');
  const ofSystems = (systems ?? []).map((system) => ({ value: valueOf({ kind: 'system', systemId: system.id }), label: system.name, group }));
  return [...ofSystems, ...ofTemplates, { value: ANOTHER, label: t('reader.findStart.another') }];
}

interface SystemFieldProps {
  readonly templates: readonly FitTemplate[];
  readonly systems: readonly GameSystem[] | null;
  /** `undefined` while nothing is chosen. */
  readonly value: SystemChoice | undefined;
  readonly onChange: (choice: SystemChoice) => void;
  /** The one template a book of scanned pages is read into; `null` for a book with text. */
  readonly scannedFor: string | null;
}

/** The game system a book is read for. */
export function SystemField({ templates, systems, value, onChange, scannedFor }: SystemFieldProps): React.JSX.Element {
  const labelId = useId();
  const options = useMemo(() => optionsOf(systems, templates), [systems, templates]);
  const scanned = scannedFor === null ? null : templates.find((template) => template.id === scannedFor)?.name ?? null;
  const readsScanned = value !== undefined && (readInto(value, { systems, collection: null, templates })?.includes(scannedFor ?? '') ?? false);
  return (
    <div className="asi-field">
      <span className="asi-field-label" id={labelId}>{t('reader.findStart.system')}</span>
      <Select value={value === undefined ? '' : valueOf(value)} placeholder={t('reader.findStart.choose')} options={options} labelledBy={labelId} onChange={(chosen) => onChange(choiceOf(chosen))} />
      {scanned !== null && value !== undefined && !readsScanned && <span className="asi-help">{t('reader.findStart.scanOnly', { template: scanned })}</span>}
    </div>
  );
}
