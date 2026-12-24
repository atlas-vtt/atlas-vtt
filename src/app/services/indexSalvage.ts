/**
 * The whole members of the JSON object that opens at `open`, as far as the text goes. A text cut short (a write stopped
 * half way) is JSON up to the cut: every member before it is whole, and a member cut inside an object keeps that
 * object's whole members, `levels` deep, so a cut asset index keeps its collections and every asset entry before the
 * cut, and no part of the entry cut.
 */
export function wholeMembers(text: string, open = text.indexOf('{'), levels = 1): Record<string, unknown> {
  const members: Record<string, unknown> = {};
  let depth = 0;
  let inString = false;
  let start = open + 1;
  let valueAt = -1;
  for (let at = open; at < text.length; at++) {
    const char = text[at];
    if (inString) {
      if (char === '\\') at++;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === ':' && depth === 1 && valueAt < 0) valueAt = at + 1;
    else if (char === '{' || char === '[') depth++;
    else if (char === '}' || char === ']') depth--;
    if ((char === ',' && depth === 1) || depth === 0) {
      Object.assign(members, JSON.parse(`{${text.slice(start, at)}}`));
      if (depth === 0) return members;
      start = at + 1;
      valueAt = -1;
    }
  }
  const value = valueAt < 0 ? -1 : text.indexOf('{', valueAt);
  if (levels > 0 && value >= 0 && text.slice(valueAt, value).trim() === '') {
    members[JSON.parse(text.slice(start, valueAt - 1)) as string] = wholeMembers(text, value, levels - 1);
  }
  return members;
}
