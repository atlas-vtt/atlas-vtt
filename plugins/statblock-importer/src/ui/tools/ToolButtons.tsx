import React from 'react';
import { t } from '../../i18n';
import { Button, LabelTooltip } from '../common/primitives';
import { ImageOff } from 'lucide-react';
import { useHandoutShown } from '../show/useHandout';
import { useBarHost } from './toolHosts';
import { useTools } from './ToolsContext';

/**
 * The book's tools, a button each named by its tooltip, the one on pressed, and beside them what the tool that is on
 * keeps in the bar (`toolHosts`). One the book cannot take yet says why and stays where it is, so the group keeps its
 * shape.
 */
export function ToolButtons(): React.JSX.Element | null {
  const tools = useTools();
  const work = useBarHost();
  const handout = useHandoutShown();
  if (!tools || tools.offered.length === 0) return null;
  return (
    <div className="asi-reader-bar__tools">
      <div className="asi-reader-tools" role="group" aria-label={t('reader.tools')}>
        {tools.offered.map(({ tool, ready }) => {
          // While players are shown a handout, showing is over: the button takes it back, as Atlas's player window bar's does.
          if (tool.id === 'show' && handout) {
            const takeBack = t('reader.show.takeBack');
            return (
              <LabelTooltip key={tool.id} label={takeBack}>
                <Button type="button" variant="ghost" size="icon" aria-label={takeBack} onClick={handout.takeBack}><ImageOff aria-hidden /></Button>
              </LabelTooltip>
            );
          }
          const label = t(ready ? tool.label : tool.untilDrafted ?? tool.label);
          const Icon = tool.icon;
          return (
            <LabelTooltip key={tool.id} label={label}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={label}
                aria-pressed={tools.active === tool.id}
                aria-disabled={!ready || undefined}
                onClick={() => {
                  if (ready) tools.toggle(tool.id);
                }}
              >
                <Icon aria-hidden />
              </Button>
            </LabelTooltip>
          );
        })}
      </div>
      <div ref={work} className="asi-reader-tools__work" />
    </div>
  );
}
