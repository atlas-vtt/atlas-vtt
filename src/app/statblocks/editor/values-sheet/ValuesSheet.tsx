import React, { useCallback, useRef, useState } from 'react';
import type { App } from 'obsidian';
import { StatblockSkeleton } from '../../../react/components/statblock/StatblockSkeleton';
import type { FieldRecord } from '../../values/fieldValues';
import { PanelFrame } from '../panel-frame/PanelFrame';
import type { ValueWriter } from '../paneServices';
import { MorePropertiesTray } from '../statblock-pane/MorePropertiesTray';
import { PaneCanvas } from '../statblock-pane/PaneCanvas';
import { PaneDiceRolls } from '../statblock-pane/PaneDiceRolls';
import { PaneHandles } from '../statblock-pane/PaneHandles';
import { NewerTemplateBar, PaneBar, TemplateMissingBar } from '../statblock-pane/PaneStates';
import type { PendingCommit } from '../statblock-pane/paneTypes';
import { useReferenceSuggest } from '../statblock-pane/useReferenceSuggest';
import { HostArtProvider, type HostArt } from './sheetArt';
import { HostMarksProvider, type HostMarks } from './sheetMarks';
import { useSheetTemplate, type SheetTemplate, type ShownTemplate } from './sheetTemplate';
import { t } from '../../../i18n';
import '../statblock-pane/statblock-pane.scss';

export interface ValuesSheetProps {
  app: App;
  template: SheetTemplate;
  /** The values, shaped as a native statblock note's properties. */
  values: FieldRecord;
  /** Applies an edit's patches to the values and tells whoever handed them in. */
  writeValues: ValueWriter;
  pendingCommit: PendingCommit;
  /** The art the Image block shows and where the token panel's choice goes; null where the plugin handed none. */
  art: HostArt | null;
  /** The plugin's doubts about values and where its answers go; null where it handed none. */
  marks: HostMarks | null;
}

const NO_PROBLEM = (): void => undefined;

function unreadableText(problems: readonly string[]): string {
  return problems[0] ? t('templateEditor.problem.unreadableWhy', { problem: problems[0] }) : t('templateEditor.problem.unreadable');
}

/** Where there is no card to draw: the state that says why. */
function Unshown({ shown }: { shown: Exclude<ShownTemplate, { status: 'drawn' }> }): React.JSX.Element {
  if (shown.status === 'loading') return <StatblockSkeleton className="atlas-sb-pane-card" />;
  return (
    <div className="atlas-sb-pane-state">
      {shown.status === 'missing' ? <TemplateMissingBar templateId={shown.id} /> : <PaneBar text={unreadableText(shown.problems)} />}
    </div>
  );
}

/**
 * The statblock pane's card over values no note holds (`statblocks.sheet` of the plugin API): drawn
 * and edited in place as beside a note, with the tray, the drag grips and the rolls. What needs a
 * note is left out: the card's ⋯ menu (edit, change or copy the template, Properties), linking
 * tokens, rests and the character's tracked values. The token panel hands the art chosen to the plugin, and
 * the plugin's marks stand beside the values they doubt.
 */
export function ValuesSheet({ app, template, values, writeValues, pendingCommit, art, marks }: ValuesSheetProps): React.JSX.Element {
  const shown = useSheetTemplate(app, template);
  const rootRef = useRef<HTMLDivElement>(null);
  const trayRef = useRef<HTMLButtonElement>(null);
  const handledFocusRequest = useRef(0);
  const [said, setSaid] = useState('');
  useReferenceSuggest(app, rootRef, shown.status === 'drawn' ? shown.template : null, values);
  const onExit = useCallback((step: 1 | -1): void => {
    if (step === 1) trayRef.current?.focus();
  }, []);

  const body = shown.status === 'drawn' ? (
    <HostArtProvider value={art}>
      <HostMarksProvider value={marks}>
        {shown.newer && <NewerTemplateBar />}
        <PaneCanvas
          app={app}
          writeValues={writeValues}
          notePath={undefined}
          collectionId={null}
          template={shown.template}
          templateName={shown.name}
          record={values}
          writable
          pendingCommit={pendingCommit}
          focusRequest={0}
          handledFocusRequest={handledFocusRequest}
          onExit={onExit}
          onWriteProblem={NO_PROBLEM}
          announce={setSaid}
        >
          <MorePropertiesTray ref={trayRef} record={values} template={shown.template} />
          <PaneHandles paneRef={rootRef} template={shown.template} />
        </PaneCanvas>
      </HostMarksProvider>
    </HostArtProvider>
  ) : <Unshown shown={shown} />;

  return (
    <PanelFrame
      ref={rootRef}
      wrap={(content) => <PaneDiceRolls app={app} collectionId={null}>{content}</PaneDiceRolls>}
      header={null}
      after={<div className="atlas-sb-pane-live" role="status" aria-live="polite">{said}</div>}
    >
      {body}
    </PanelFrame>
  );
}
