import React from 'react';
import { t } from '../../../../i18n';
import type { TemplateBlock } from '../../../model/templateTypes';
import { editBlock } from '../inspector/blockEdits';
import { ChoiceSetting } from '../inspector/InspectorControls';
import type { EditorSession } from '../sessionTypes';

interface PlayerPageSettingProps {
  block: TemplateBlock;
  session: EditorSession;
}

/** Which page of an online player's book shows a tile: their sheet, or beside their abilities and spells. */
export function PlayerPageSetting({ block, session }: PlayerPageSettingProps): React.JSX.Element {
  return (
    <ChoiceSetting<'sheet' | 'abilities'>
      label={t('statblock.playerPage')}
      value={block.playerPage ?? 'sheet'}
      options={[{ value: 'sheet', label: t('statblock.playerPageSheet') }, { value: 'abilities', label: t('templateEditor.abilities') }]}
      onChange={(page) => editBlock(session, block.id, block.type, { playerPage: page === 'sheet' ? undefined : page })}
    />
  );
}
