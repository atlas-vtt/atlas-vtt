import React from 'react';
import atlasIconUrl from '../../assets/brand/atlas-icon.webp';
import { ATLAS_ID, type UpdatePart } from '../parts/updateParts';

/** A part's picture: Atlas's own, the one a companion gave, or the first letter of its name on a tile. */
export function PartIcon({ part, large = false }: { part: UpdatePart; large?: boolean }): React.JSX.Element {
  const className = `atlas-updates-icon${large ? ' atlas-updates-icon--large' : ''}`;
  // Not in a `?:`: the bundler would paste the imported data URL again there.
  if (part.id === ATLAS_ID) return <img className={className} src={atlasIconUrl} alt="" draggable={false} />;
  if (part.icon) return <img className={className} src={part.icon} alt="" draggable={false} />;
  return <span className={`${className} atlas-updates-icon--letter`} aria-hidden="true">{Array.from(part.name)[0]?.toUpperCase()}</span>;
}
