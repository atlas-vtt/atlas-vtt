import { crc32, deflateSync } from 'node:zlib';

/** A minimal PNG encoder for test pictures: 8-bit RGB or RGBA, no filtering. */

function chunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

export function encodePng(width: number, height: number, pixels: Uint8Array, channels: 3 | 4): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = channels === 4 ? 6 : 2;
  const rows = Buffer.alloc((width * channels + 1) * height);
  for (let y = 0; y < height; y++) {
    rows[y * (width * channels + 1)] = 0;
    rows.set(pixels.subarray(y * width * channels, (y + 1) * width * channels), y * (width * channels + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/** A picture: a disc of `colour` on transparency (RGBA) or on a flat background (RGB). */
export function discPicture(size: number, colour: readonly [number, number, number], transparent: boolean): Uint8Array {
  const channels = transparent ? 4 : 3;
  const pixels = new Uint8Array(size * size * channels);
  const centre = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inside = Math.hypot(x - centre, y - centre) <= size * 0.45;
      const at = (y * size + x) * channels;
      const shade = inside ? colour : ([235, 225, 200] as const);
      pixels[at] = shade[0] + ((x * 3) % 20);
      pixels[at + 1] = shade[1];
      pixels[at + 2] = shade[2] + ((y * 5) % 20);
      if (transparent) pixels[at + 3] = inside ? 255 : 0;
    }
  }
  return encodePng(size, size, pixels, channels);
}
