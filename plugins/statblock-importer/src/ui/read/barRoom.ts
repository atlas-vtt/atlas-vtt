/**
 * Whether a bar's controls stand in one row with each at the width it asks for before it grows or gives way, as a
 * wrapping row decides where to break. It is measured from the bar as it is laid out (`data-measuring`,
 * `_book-bar.scss`), so it holds for any control the bar holds and any font it is set in. The bar is laid out once more
 * for it: call it once per change, never per frame.
 */
export function holdsInOneRow(bar: HTMLElement): boolean {
  const view = bar.ownerDocument.defaultView;
  if (!view) return true;
  bar.setAttribute('data-measuring', '');
  const end = bar.getBoundingClientRect().left + bar.clientLeft + bar.clientWidth - parseFloat(view.getComputedStyle(bar).paddingRight);
  const reach = Math.max(-Infinity, ...[...bar.children].filter((item) => inRow(item, view)).map((item) => item.getBoundingClientRect().right));
  bar.removeAttribute('data-measuring');
  // Half a pixel for the rounding of fractional widths.
  return reach <= end + 0.5;
}

function inRow(item: Element, view: Window): boolean {
  if (item.getClientRects().length === 0) return false;
  const { position } = view.getComputedStyle(item);
  return position !== 'absolute' && position !== 'fixed';
}
