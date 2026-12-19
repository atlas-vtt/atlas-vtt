/** The characters of a page's text layer a DOM selection covers, by the index of each span's first character. */

const SPAN = '.asi-reader-text__span';

/** The page's characters the selection covers, `from` to `to` (the end left out); `null` where it covers none of `layer`. */
export function selectedChars(layer: Element, selection: Selection | null): { readonly from: number; readonly to: number } | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const span of Array.from(layer.querySelectorAll(SPAN))) {
    if (!range.intersectsNode(span)) continue;
    const first = Number(span.getAttribute('data-first'));
    const text = span.firstChild;
    const start = range.startContainer === text ? first + range.startOffset : first;
    const end = range.endContainer === text ? first + range.endOffset : first + (span.textContent?.length ?? 0);
    from = Math.min(from, start);
    to = Math.max(to, end);
  }
  return Number.isFinite(from) && to > from ? { from, to } : null;
}
