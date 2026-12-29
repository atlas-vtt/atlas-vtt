/** A browser-encoded JPEG with an optional EXIF orientation, leaving the stored pixels alone. */
export async function orientedJpeg(canvas: OffscreenCanvas, orientation: number): Promise<Blob> {
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 1 });
  if (orientation === 1) return blob;
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = new Uint8Array([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body]);
  return new Blob([jpeg.slice(0, 2), app1, jpeg.slice(2)], { type: 'image/jpeg' });
}
