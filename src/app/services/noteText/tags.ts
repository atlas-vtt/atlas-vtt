/** A tag as it should be written, whole: its name, its attributes, and the slash of one that closes itself. */
export const TAG = /<([a-z][a-z0-9:_.-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/iy;
const CLOSING_TAG = /<\/[a-z][a-z0-9:_.-]*\s*>/iy;
/** An address of the web in angle brackets. */
export const WEB_LINK = /<((?:https?|mailto):[^\s<>]*|[^\s<>@:/]+@[^\s<>]+)>/iy;

/** Where the well-formed tag, end tag or address in angle brackets at `at` ends; null where none stands there. */
export function tagEnd(text: string, at: number): number | null {
  for (const pattern of [TAG, CLOSING_TAG, WEB_LINK]) {
    pattern.lastIndex = at;
    if (pattern.test(text)) return pattern.lastIndex;
  }
  return null;
}
