/** What a file of a format holds. */
export type AssetKind = 'still-image' | 'animated-image' | 'video';

/** Where Atlas takes files by their extension. A place takes only the formats that name it. */
export type AssetPlace =
  /** Decoded into a bitmap for a texture (`decodeImage`): token art, map images, insets. */
  | 'decoded-image'
  /** Shown to players from a note or the file explorer. */
  | 'shown-image'
  /** A map's own file used as its scene's thumbnail when it has none. */
  | 'map-thumbnail'
  /** Offered from the vault as a player's picture. */
  | 'party-picture'
  /** Played as an animated map. */
  | 'video-map'
  /** Played as a token's art. */
  | 'token-video';

export interface AssetFormat {
  readonly mime: string;
  readonly kind: AssetKind;
  readonly places: readonly AssetPlace[];
}

const COMMON_IMAGE: readonly AssetPlace[] = ['decoded-image', 'shown-image', 'map-thumbnail', 'party-picture'];
const NO_THUMBNAIL: readonly AssetPlace[] = ['decoded-image', 'shown-image', 'party-picture'];
const VIDEO: readonly AssetPlace[] = ['video-map', 'token-video'];

// A Map, not an object: an extension such as `constructor` must find nothing.
const FORMATS = new Map<string, AssetFormat>([
  ['png', { mime: 'image/png', kind: 'still-image', places: COMMON_IMAGE }],
  ['jpg', { mime: 'image/jpeg', kind: 'still-image', places: COMMON_IMAGE }],
  ['jpeg', { mime: 'image/jpeg', kind: 'still-image', places: COMMON_IMAGE }],
  ['webp', { mime: 'image/webp', kind: 'still-image', places: COMMON_IMAGE }],
  ['gif', { mime: 'image/gif', kind: 'animated-image', places: COMMON_IMAGE }],
  ['svg', { mime: 'image/svg+xml', kind: 'still-image', places: NO_THUMBNAIL }],
  ['bmp', { mime: 'image/bmp', kind: 'still-image', places: NO_THUMBNAIL }],
  ['avif', { mime: 'image/avif', kind: 'still-image', places: ['party-picture'] }],
  ['ico', { mime: 'image/x-icon', kind: 'still-image', places: ['decoded-image'] }],
  ['tiff', { mime: 'image/tiff', kind: 'still-image', places: ['decoded-image'] }],
  ['tif', { mime: 'image/tiff', kind: 'still-image', places: ['decoded-image'] }],
  // Videos Chromium plays: WebM with VP8 or VP9, MP4 with H.264. An M4V plays as an MP4.
  ['webm', { mime: 'video/webm', kind: 'video', places: VIDEO }],
  ['mp4', { mime: 'video/mp4', kind: 'video', places: VIDEO }],
  ['m4v', { mime: 'video/mp4', kind: 'video', places: VIDEO }],
]);

/** The extension of a file name or vault path, lower case; empty where it has none. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  const slash = name.lastIndexOf('/');
  return dot > slash ? name.slice(dot + 1).toLowerCase() : '';
}

/** The format of an extension in any case; undefined for one Atlas does not know. */
export function formatOf(extension: string): AssetFormat | undefined {
  return FORMATS.get(extension.toLowerCase());
}

/** Whether `place` takes files with `extension`, in any case. */
export function takesExtension(place: AssetPlace, extension: string): boolean {
  return formatOf(extension)?.places.includes(place) ?? false;
}

/** The MIME type `place` reads a file with `extension` as; undefined where it does not take it. */
export function mimeTypeIn(place: AssetPlace, extension: string): string | undefined {
  const format = formatOf(extension);
  return format?.places.includes(place) ? format.mime : undefined;
}

/** The extensions `place` takes, lower case, in the table's order. */
export function extensionsTakenBy(place: AssetPlace): string[] {
  return [...FORMATS].filter(([, format]) => format.places.includes(place)).map(([extension]) => extension);
}
