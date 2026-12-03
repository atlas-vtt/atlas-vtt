import React, { useId } from 'react';
import { TooltipProvider } from '../../packages/components/primitives/tooltip';
import { SurfaceMenuProvider } from './interaction/SurfaceMenuProvider';
import { StatblockPane } from './statblock-pane/StatblockPane';
import type { StatblockPaneProps } from './statblock-pane/paneTypes';
import { TemplateEditorSurface, type TemplateEditorSurfaceProps } from './template-editor/TemplateEditorSurface';
import { ValuesSheet, type ValuesSheetProps } from './values-sheet/ValuesSheet';

/** What the statblock editor draws: the pane beside a note (in the note's own view), the template editor (`atlas-statblock-template`), or the pane's card over values another plugin holds. */
export type StatblockEditorSurface =
  | { kind: 'statblock-pane'; props: StatblockPaneProps }
  | { kind: 'template-editor'; props: TemplateEditorSurfaceProps }
  | { kind: 'values-sheet'; props: ValuesSheetProps };

function surfaceContent(surface: StatblockEditorSurface): React.JSX.Element {
  switch (surface.kind) {
    case 'statblock-pane': return <StatblockPane {...surface.props} />;
    case 'template-editor': return <TemplateEditorSurface {...surface.props} />;
    case 'values-sheet': return <ValuesSheet {...surface.props} />;
  }
}

/**
 * The React root the statblock editor mounts (§4.6): the pane beside a note
 * (`NoteStatblockPanel`), and the template editor's view. Each renders it
 * with its surface; tooltips share one provider.
 */
export function StatblockEditorRoot({ surface }: { surface: StatblockEditorSurface }): React.JSX.Element {
  // Each surface's menus open in its own document and are marked as its own (§5.1).
  const ownerId = useId();
  return (
    <TooltipProvider delayDuration={300}>
      <SurfaceMenuProvider ownerId={ownerId}>
        <div className="atlas-statblock-editor" data-surface={surface.kind} data-atlas-surface={ownerId}>
          {surfaceContent(surface)}
        </div>
      </SurfaceMenuProvider>
    </TooltipProvider>
  );
}
