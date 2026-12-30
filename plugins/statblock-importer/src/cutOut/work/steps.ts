import type { SettleEdges } from '../cutOut';

/** Interim step until `edges/` takes its place: the edge is as sharp as the likelihood. */
export const settleEdges: SettleEdges = (bare, likely, known) => {
  const rgba = bare.rgba.slice();
  for (let at = 0; at < known.data.length; at++) rgba[at * 4 + 3] = known.data[at] === 0 ? 0 : likely.data[at]!;
  return { ...bare, rgba };
};
