function tiff(orientation: number): number[] {
  return [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
}

/** A PNG eXIf chunk including the CRC of its type and payload. */
export function pngExif(orientation: number): Uint8Array<ArrayBuffer> {
  const data = tiff(orientation);
  const bytes = new Uint8Array([0, 0, 0, data.length, 0x65, 0x58, 0x49, 0x66, ...data, 0, 0, 0, 0]);
  let crc = -1;
  for (const byte of bytes.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  new DataView(bytes.buffer).setUint32(bytes.length - 4, ~crc);
  return bytes;
}

export function jpegExif(orientation: number): Uint8Array<ArrayBuffer> {
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff(orientation)];
  return new Uint8Array([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body]);
}

/** A browser-encoded JPEG with an optional EXIF orientation, leaving the stored pixels alone. */
export async function orientedJpeg(canvas: OffscreenCanvas, orientation: number): Promise<Blob> {
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 1 });
  if (orientation === 1) return blob;
  return new Blob([blob.slice(0, 2), jpegExif(orientation), blob.slice(2)], { type: 'image/jpeg' });
}
