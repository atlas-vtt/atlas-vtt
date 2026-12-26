import React from 'react';
import atlasIconUrl from '../../assets/brand/atlas-icon.webp';
import { ATLAS_ID, type UpdatePart } from '../parts/updateParts';

/** A part's picture: Atlas's own, the one a companion gave, or the first letter of its name on a tile. */
export function PartIcon({ part, large = false }: { part: UpdatePart; large?: boolean }): React.JSX.Element {
  const className = `atlas-updates-icon${large ? ' atlas-updates-icon--large' : ''}`;
  const src = part.id === ATLAS_ID ? atlasIconUrl : part.icon;
  if (src) return <img className={className} src={src} alt="" draggable={false} />;
  return <span className={`${className} atlas-updates-icon--letter`} aria-hidden="true">{Array.from(part.name)[0]?.toUpperCase()}</span>;
}
