/** Words a name's initials pass over ("Knight of the Realm" is KR). */
const SMALL = new Set(['a', 'an', 'and', 'of', 'the', 'in', 'on', 'to', 'for', 'with']);

const isLower = (word: string): boolean => {
  const [first = ''] = word;
  return first === first.toLowerCase() && first !== first.toUpperCase();
};

/** A name's initials, one letter a word, three at most: words set small beside others are passed over, in whatever language they are. */
export function initials(name: string): string {
  const words = name.split(/[\s\-–—_/]+/).map((word) => word.replace(/^[^\p{L}\p{N}]+/u, '')).filter(Boolean);
  const large = words.filter((word) => !SMALL.has(word.toLowerCase()) && !isLower(word));
  const kept = large.length > 0 ? large : words.filter((word) => !SMALL.has(word.toLowerCase()));
  return (kept.length > 0 ? kept : words).slice(0, 3).map((word) => ([...word][0] ?? '').toUpperCase()).join('');
}
