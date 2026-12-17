import React from 'react';
import { TokenPortrait } from '../../../packages/components/shared/TokenPortrait';
import type { ImageBlock } from '../../model/templateTypes';
import { useSheet } from '../../render/sheetContext';
import { statblockImageSrc } from '../../render/shared/statblockImage';
import { valueText } from '../../values/valueText';
import { TokenSocketFace } from './TokenSocketFace';
import { t } from '../../../i18n';
import './token-socket.scss';

/**
 * The Image block as the note view draws it beside a note, without its panel: where no token can be
 * linked (the template editor, values no note holds and no plugin hands art for), so the block keeps
 * the socket's box and takes no clicks.
 */
export function InertTokenSocket({ block, art }: { block: ImageBlock; art: React.ReactNode }): React.JSX.Element {
  const { state, app, sourcePath } = useSheet();
  const named = valueText(state.reader(block.field));
  const src = app && named ? statblockImageSrc(app, named, sourcePath) : '';
  const shown = block.shape === 'token' && src ? <TokenPortrait className="atlas-sb-token-image" src={src} alt="" showRing /> : art;
  const prompt = named ? t('templateEditor.art.missing') : t('templateEditor.art.add');
  return <TokenSocketFace shape={block.shape} art={src ? shown : null} prompt={prompt} tabIndex={-1} />;
}
