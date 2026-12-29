import React, { useEffect, useId, useState } from 'react';
import { Crosshair, TriangleAlert } from 'lucide-react';
import { rectHeight, rectWidth, unionAll, type Rect } from '../../../geometry/rect';
import { t, type MessageKey } from '../../../i18n';
import { TOKEN_FIELDS, type NumberedRole } from '../../../ownSchema/tokenFields';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { flagsOn, shownDoubts } from '../../../scanJob/book/doubts';
import { doubtText } from '../../../scanJob/doubt';
import { regionOf } from '../../../scanJob/fieldRegions';
import { Button, LabelTooltip } from '../../common/primitives';
import { useBookView } from './BookContext';
import { textOf } from './fieldValues';
import { PrintPiece } from './PrintPiece';
import type { OwnActions } from './ownActions';

export const TOKEN_LABELS: Readonly<Record<NumberedRole, MessageKey>> = { 'hit-points': 'token.hitPoints', armour: 'token.armour', initiative: 'token.initiative' };
/** The print beside a number: as high as its field allows, and as wide as the row has room. */
const PRINT_HEIGHT = 22;
const PRINT_WIDTH = 150;
/** Points of the page around the words, so their ink is whole. */
const ROOM = 1.5;

interface Piece { readonly page: number; readonly rect: Rect }

/** The printed line the number was read from: the first of its lines, on whichever page. */
function pieceOf(statblock: DraftStatblock, key: string): Piece | null {
  for (const page of [statblock.page, ...Object.keys(statblock.regionsBeyond ?? {}).map(Number)]) {
    const [first, ...rest] = regionOf(statblock, key, page) ?? [];
    if (!first) continue;
    const rect = unionAll([first, ...rest.filter((each) => each[1] < first[3] && each[3] > first[1])]) ?? first;
    return { page, rect: [rect[0] - ROOM, rect[1] - ROOM, rect[2] + ROOM, rect[3] + ROOM] };
  }
  return null;
}

function TokenRow({ statblock, role, field, actions }: { statblock: DraftStatblock; role: NumberedRole; field: string; actions: OwnActions }): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const id = useId();
  const held = textOf(statblock.fields[field]);
  const [text, setText] = useState(held);
  useEffect(() => setText(held), [held]);
  const piece = pieceOf(statblock, field);
  const doubt = shownDoubts(statblock).find((each) => flagsOn([each], field).length > 0);
  const armed = viewer.tool.kind === 'point' && viewer.tool.statblockId === statblock.id && viewer.tool.key === field;
  const label = t(TOKEN_LABELS[role]);
  const point = t('token.point');
  const commit = (): void => {
    if (text.trim() !== held) actions.typed(statblock, field, text);
  };
  return (
    <div className="asi-token-row" onPointerEnter={() => dispatch({ type: 'hoverField', statblockId: statblock.id, key: field })} onPointerLeave={() => dispatch({ type: 'hoverField', statblockId: statblock.id, key: null })}>
      <label className="asi-token-row__label" htmlFor={id}>{label}</label>
      <input
        id={id}
        className="asi-token-row__value"
        value={text}
        placeholder="–"
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          else if (event.key === 'Escape') setText(held);
        }}
      />
      <span className="asi-token-row__print">
        {piece && <PrintPiece page={piece.page} rect={piece.rect} width={Math.min(PRINT_WIDTH, (PRINT_HEIGHT * rectWidth(piece.rect)) / Math.max(1, rectHeight(piece.rect)))} label={t('print.title')} />}
        {doubt && (
          <LabelTooltip label={doubtText(doubt)}>
            <span className="asi-token-row__doubt" role="img" aria-label={doubtText(doubt)}><TriangleAlert aria-hidden /></span>
          </LabelTooltip>
        )}
      </span>
      <LabelTooltip label={point}>
        <Button type="button" variant="ghost" size="icon" className="asi-token-row__point" aria-label={`${point}: ${label}`} aria-pressed={armed} onClick={() => dispatch(armed ? { type: 'cancel' } : { type: 'point', statblockId: statblock.id, key: field, turn: piece?.page ?? statblock.page })}>
          <Crosshair aria-hidden />
        </Button>
      </LabelTooltip>
    </div>
  );
}

/**
 * What a token takes from the statblock, over its sheet: each number beside the piece of the page it was read from. One the
 * reading is not sure of is empty, and says why. Pointed at on the page once, it is right for every statblock set alike; a
 * number typed is this statblock's alone.
 */
export function TokenLine({ statblock, actions }: { statblock: DraftStatblock; actions: OwnActions }): React.JSX.Element {
  const title = useId();
  return (
    <section className="asi-token-line" aria-labelledby={title}>
      <h4 id={title} className="asi-token-line__title">{t('token.title')}</h4>
      {TOKEN_FIELDS.map(({ role, key }) => <TokenRow key={key} statblock={statblock} role={role} field={key} actions={actions} />)}
    </section>
  );
}
