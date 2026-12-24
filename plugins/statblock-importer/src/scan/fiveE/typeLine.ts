import type { FiveEFields } from '../scanTypes';
import { distance } from './textDistance';

const SIZES: readonly string[] = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];

/** The size a line begins with, one misread letter allowed; null when it begins with none. */
export function sizeOf(text: string): string | null {
  const word = /^([A-Za-z]+)/.exec(text)?.[1] ?? '';
  return SIZES.find((size) => distance(size.toLowerCase(), word.toLowerCase()) <= 1) ?? null;
}

/**
 * The line under the name: "Large Aberration (Shapechanger), Lawful Evil". A size may be joined by
 * "or" with another size or with "Smaller" or "Larger": "Medium or Small", "Huge or Smaller".
 */
export function readTypeLine(text: string): Pick<FiveEFields, 'size' | 'type' | 'subtype' | 'alignment'> {
  const line = text.replace(/\s+,/g, ',').replace(/\s+/g, ' ');
  const comma = line.lastIndexOf(',');
  const head = comma >= 0 ? line.slice(0, comma) : line;
  const alignment = comma >= 0 ? line.slice(comma + 1).trim() : '';
  const match = /^((?:Tiny|Small|Medium|Large|Huge|Gargantuan)(?: or (?:Tiny|Small|Medium|Large|Huge|Gargantuan|Smaller|Larger)\b)*)\s+(.*?)(?:\s*\(([^)]*)\)?)?$/i.exec(head.replace(/^(\w+)/, (word) => sizeOf(word) ?? word));
  if (!match) return { type: head, ...(alignment ? { alignment } : {}) };
  const subtype = match[3];
  return {
    size: (match[1] ?? '').trim(),
    type: (match[2] ?? '').trim(),
    ...(subtype ? { subtype: subtype.trim() } : {}),
    ...(alignment ? { alignment } : {}),
  };
}
