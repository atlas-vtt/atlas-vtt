/** How many letters must be changed, added or dropped to make one text of the other. */
export function distance(a: string, b: string): number {
  const row = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let diagonal = row[0] ?? 0;
    row[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const above = row[i] ?? 0;
      row[i] = Math.min(above + 1, (row[i - 1] ?? 0) + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[a.length] ?? 0;
}

/** A text's letters alone, in capitals. */
export function squash(text: string): string {
  return text.toUpperCase().replace(/[^A-Z]/g, '');
}

/** A recognised line without the bars and leading specks a border or a stain leaves in it. */
export function clean(text: string): string {
  return text.replace(/[|\u00a6]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s'"`.,:;_~-]+(?=[A-Za-z(])/, '').trim();
}
