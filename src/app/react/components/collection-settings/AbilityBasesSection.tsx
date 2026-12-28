import React, { useMemo, useState } from 'react';
import { Plus, Table, Trash2 } from 'lucide-react';
import type { App } from 'obsidian';
import { t } from '../../../i18n';
import type { LootBase } from '../../../loot/LootBaseReader';
import { Button } from '../../../packages/components/primitives/button';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { baseName } from '../../../utils/pathUtils';
import LinkedNotePicker from '../LinkedNotePicker';
import { useLootBases } from '../loot/useLootBases';
import { baseSummary } from './random-tables/baseSummary';

/** A base of abilities, as the list of templates above it draws its rows. */
function AbilityBaseRow({ path, base, onRemove }: { path: string; base: LootBase | undefined; onRemove: () => void }): React.ReactElement {
  return (
    <li className="atlas-sb-templates__row">
      <span className="atlas-sb-templates__name">{base?.name ?? baseName(path).replace(/\.base$/i, '')}</span>
      <span className="atlas-sb-templates__usage">{baseSummary(base, (count) => t('csm.abilities.count', { count }))}</span>
      <LabelTooltip label={t('csm.abilities.removeBase')}>
        <Button variant="ghost" size="icon" className="atlas-sb-templates__more" onClick={onRemove}><Trash2 /></Button>
      </LabelTooltip>
    </li>
  );
}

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
    <div className="atlas-csm-field atlas-sb-templates">
      <div className="atlas-sb-roles__head">
        <span className="atlas-csm-label">{t('csm.abilities.title')}</span>
        {!adding && (
          <Button variant="ghost" className="atlas-csm-add-btn atlas-sb-roles__revert" onClick={() => setAdding(true)}>
            <Plus />
            {t('tables.settings.addBase')}
          </Button>
        )}
      </div>
      <p className="atlas-csm-hint">{t('csm.abilities.hint')}</p>
      {adding && (
        <div className="atlas-csm-loot-picker">
          <LinkedNotePicker app={app} files={files} noun="bases" icon={Table} onSelect={add} />
          <Button variant="ghost" className="atlas-csm-add-btn" onClick={() => setAdding(false)}>{t('common.cancel')}</Button>
        </div>
      )}
      {bases.length > 0 && (
        <ul className="atlas-sb-templates__list" aria-label={t('csm.abilities.title')}>
          {bases.map((path) => (
            <AbilityBaseRow key={path} path={path} base={read.find((base) => base.path === path)} onRemove={() => onChange(bases.filter((each) => each !== path))} />
          ))}
        </ul>
      )}
    </div>
  );
}
