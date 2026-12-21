/**
 * Short fingerprints of what was written, to tell later whether a file is still as it was written.
 * Not a security hash: two halves of a 64-bit mix over the units of the content. Pure.
 */

function mixed(length: number, unitAt: (index: number) => number): string {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < length; index++) {
    const unit = unitAt(index);
    high = Math.imul(high ^ unit, 2654435761);
    low = Math.imul(low ^ unit, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return `${length.toString(36)}-${(high >>> 0).toString(36)}${(low >>> 0).toString(36)}`;
}

export function textFingerprint(text: string): string {
  return mixed(text.length, (index) => text.charCodeAt(index));
}

export function bytesFingerprint(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  return mixed(bytes.length, (index) => bytes[index] ?? 0);
}
