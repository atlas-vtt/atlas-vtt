/**
 * A traineddata file is a table of offsets followed by its components: a 32-bit count, then one
 * 64-bit offset per component type (-1 where the file has none), all little-endian. Components
 * lie in the order of their types, each up to the next one's offset.
 */

/** The first of the component types the LSTM recogniser reads: its network, dawgs, unicharset, recoder and version. */
const FIRST_LSTM_COMPONENT = 17;
const ABSENT = -1n;

interface Component {
  readonly type: number;
  readonly bytes: Uint8Array;
}

function components(file: Uint8Array): { count: number; parts: Component[] } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const count = view.getInt32(0, true);
  if (count < FIRST_LSTM_COMPONENT || 4 + count * 8 > file.byteLength) throw new Error('Not a traineddata file.');
  const starts: { type: number; offset: number }[] = [];
  for (let type = 0; type < count; type++) {
    const offset = view.getBigInt64(4 + type * 8, true);
    if (offset !== ABSENT) starts.push({ type, offset: Number(offset) });
  }
  const parts = starts.map(({ type, offset }, index) => ({ type, bytes: file.subarray(offset, starts[index + 1]?.offset ?? file.byteLength) }));
  return { count, parts };
}

/**
 * The same traineddata with only the components the LSTM recogniser reads, laid out as Tesseract's
 * `combine_tessdata` writes them.
 */
export function lstmComponents(file: Uint8Array): Uint8Array {
  const { count, parts } = components(file);
  const kept = parts.filter((part) => part.type >= FIRST_LSTM_COMPONENT);
  if (!kept.length) throw new Error('The traineddata holds no LSTM model.');
  const header = 4 + count * 8;
  const out = new Uint8Array(header + kept.reduce((size, part) => size + part.bytes.byteLength, 0));
  const view = new DataView(out.buffer);
  view.setInt32(0, count, true);
  for (let type = 0; type < count; type++) view.setBigInt64(4 + type * 8, ABSENT, true);
  let offset = header;
  for (const part of kept) {
    view.setBigInt64(4 + part.type * 8, BigInt(offset), true);
    out.set(part.bytes, offset);
    offset += part.bytes.byteLength;
  }
  return out;
}
