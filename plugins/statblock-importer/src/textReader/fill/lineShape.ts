/**
 * The shape of a line, for telling whether a slot line is set like the one the GM confirmed: its
 * case (capitals, title case, lower case), whether it holds digits, and its separators. Words and
 * numbers themselves do not count.
 */
export function lineShape(text: string): string {
  const letters = text.replace(/[^\p{L}]/gu, '');
  const casing = !letters ? 'none' : letters === letters.toUpperCase() ? 'caps' : /^\p{Lu}/u.test(text.trim()) ? 'title' : 'lower';
  const digits = /\d/.test(text) ? 'digits' : 'words';
  const separators = text.replace(/[\p{L}\p{N}\s'\u2019]/gu, '').replace(/(.)\1+/g, '$1');
  return `${casing}|${digits}|${separators}`;
}
