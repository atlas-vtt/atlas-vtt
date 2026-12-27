import { foldText } from '../../utils/foldText';

export interface FoundPart {
  readonly text: string;
  readonly found: boolean;
}

/** A character as a search compares it; one that would become several stays, or every place after it would shift. */
const foldedChar = (char: string): string => {
  const folded = foldText(char);
  return folded.length === char.length ? folded : char;
};

/** A text cut into what a search finds in it and the rest: "fahrmann" finds "Fährmann" with its umlaut. */
export function foundParts(text: string, query: string): FoundPart[] {
  const sought = foldText(query.trim());
  if (sought === '') return [{ text, found: false }];
  const whole = text.normalize('NFC');
  const compared = [...whole].map(foldedChar).join('');
  const parts: FoundPart[] = [];
  let from = 0;
  for (let at = compared.indexOf(sought); at >= 0; at = compared.indexOf(sought, from)) {
    if (at > from) parts.push({ text: whole.slice(from, at), found: false });
    from = at + sought.length;
    parts.push({ text: whole.slice(at, from), found: true });
  }
  if (from < whole.length) parts.push({ text: whole.slice(from), found: false });
  return parts;
}
