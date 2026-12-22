import React, { useMemo, useState } from 'react';
import { Plus, Table } from 'lucide-react';
import type { App } from 'obsidian';
import { t } from '../../../i18n';
import { Button } from '../../../packages/components/primitives/button';
import LinkedNotePicker from '../LinkedNotePicker';
import { useLootBases } from '../loot/useLootBases';
import { BaseSourceRow } from './random-tables/BaseSourceRow';

interface AbilityBasesSectionProps {
  app: App;
  bases: readonly string[];
  onChange: (bases: string[]) => void;
}

/** The bases whose notes are abilities ready to give a character: open, each of their rows has the button for it. */
export function AbilityBasesSection({ app, bases, onChange }: AbilityBasesSectionProps): React.ReactElement {
  const read = useLootBases(app, bases).bases;
  const [adding, setAdding] = useState(false);
  const files = useMemo(() => app.vault.getFiles().filter((file) => file.extension === 'base'), [app]);
  const add = (path: string): void => {
    if (!bases.includes(path)) onChange([...bases, path]);
    setAdding(false);
  };
  return (
    <div className="atlas-csm-field atlas-csm-loot-bases">
      <span className="atlas-csm-label">{t('csm.abilities.title')}</span>
      <p className="atlas-csm-hint">{t('csm.abilities.hint')}</p>
      {bases.map((path) => (
        <BaseSourceRow key={path} path={path} base={read.find((base) => base.path === path)} holds="abilities" onRemove={() => onChange(bases.filter((each) => each !== path))} />
      ))}
      {adding ? (
        <div className="atlas-csm-loot-picker">
          <LinkedNotePicker app={app} files={files} noun="bases" icon={Table} onSelect={add} />
          <Button variant="ghost" className="atlas-csm-add-btn" onClick={() => setAdding(false)}>{t('common.cancel')}</Button>
        </div>
      ) : (
        <Button variant="ghost" className="atlas-csm-add-btn" onClick={() => setAdding(true)}>
          <Plus />
          {t('tables.settings.addBase')}
        </Button>
      )}
    </div>
  );
}
