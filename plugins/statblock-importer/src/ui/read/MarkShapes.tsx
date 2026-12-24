import React from 'react';
import type { HighlightShape } from '../../read/highlightShape';
import type { PageSize } from './placed';

/**
 * An overlay as large as the page whose drawing is in page points (`viewBox`): what it holds scales with the page, at any
 * zoom, with nothing built again. Takes no press: a press finds what it lies on by the shapes themselves.
 */
export function MarkLayer({ page, className, children }: { page: PageSize; className: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <svg className={`asi-reader-marks ${className}`} viewBox={`0 0 ${page.width} ${page.height}`} preserveAspectRatio="none" aria-hidden="true">
      {children}
    </svg>
  );
}

/** Shapes drawn as one path each, filled in one pass, so where two lines meet nothing shows. */
export function MarkShapes({ shapes, className, ...data }: { shapes: readonly HighlightShape[]; className: string } & Record<`data-${string}`, string | boolean | undefined>): React.JSX.Element {
  return <>{shapes.map((shape) => <path key={shape.path} d={shape.path} className={className} {...data} />)}</>;
}
