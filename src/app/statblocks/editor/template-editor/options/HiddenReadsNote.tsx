import React from 'react';
import { t } from '../../../../i18n';
import { hiddenReads } from '../../../../online/gm/book/playerAccess';
import { fieldByKey } from '../../../model/fieldKeys';
import type { StatblockTemplate, TemplateBlock } from '../../../model/templateTypes';
import { SettingNote } from '../inspector/InspectorControls';

interface HiddenReadsNoteProps {
  block: TemplateBlock;
  template: StatblockTemplate;
}

/** Tells the GM that players miss a tile, or a part of it, because it is worked out from a value hidden from them. */
export function HiddenReadsNote({ block, template }: HiddenReadsNoteProps): React.JSX.Element | null {
  const { keys, whole } = hiddenReads(template, block);
  if (keys.length === 0) return null;
  const names = keys.map((key) => fieldByKey(template.fields, key)?.label.trim() || key).join(', ');
  return <SettingNote tone="warning">{t(whole ? 'statblock.playersMissTile' : 'statblock.playersMissPart', { names })}</SettingNote>;
}
