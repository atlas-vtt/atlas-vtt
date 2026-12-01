import { describe, expect, it } from 'vitest';
import { extensionOf, extensionsTakenBy, formatOf, mimeTypeIn, takesExtension, type AssetPlace } from '../../src/app/utils/assetFormats';

/** Each place's own list as it stood before the table, copied from its file. */
const OLD_LISTS: Record<AssetPlace, readonly string[]> = {
  // services/ImageDisplayService.ts and plugin/registerCommands.ts, the same list twice.
  'shown-image': ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg', 'webp'],
  // packages/components/asset-manager/utils/assetFormatters.ts, sceneThumbnailUrl.
  'map-thumbnail': ['jpg', 'jpeg', 'png', 'webp', 'gif'],
  // react/components/collection-settings/partyImages.ts.
  'party-picture': ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg'],
  // pixi/decodedImage.ts, the keys of its MIME table.
  'decoded-image': ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'tiff', 'tif'],
  // pixi/mosaicCanvas/video/videoMapFiles.ts, VIDEO_MAP_EXTENSIONS.
  'video-map': ['webm', 'mp4', 'm4v'],
  // New with video tokens: the videos maps take.
  'token-video': ['webm', 'mp4', 'm4v'],
};

/** pixi/decodedImage.ts's MIME table as it stood. */
const OLD_DECODE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  tiff: 'image/tiff',
  tif: 'image/tiff',
};

const sorted = (list: readonly string[]): string[] => [...list].sort();

describe('the table of asset formats', () => {
  it.each(Object.keys(OLD_LISTS) as AssetPlace[])('gives %s exactly the extensions it took before', (place) => {
    expect(sorted(extensionsTakenBy(place))).toEqual(sorted(OLD_LISTS[place]));
  });

  it('takes an extension in any case, and nothing for a name Object.prototype holds', () => {
    expect(takesExtension('shown-image', 'PNG')).toBe(true);
    expect(takesExtension('map-thumbnail', 'svg')).toBe(false);
    expect(takesExtension('decoded-image', 'constructor')).toBe(false);
    expect(formatOf('toString')).toBeUndefined();
  });

  it('reads each image decoded for a texture as the MIME type it was read as before, and none it does not take', () => {
    for (const [extension, mime] of Object.entries(OLD_DECODE_MIME)) expect(mimeTypeIn('decoded-image', extension.toUpperCase())).toBe(mime);
    expect(mimeTypeIn('decoded-image', 'avif')).toBeUndefined();
    // ImageDisplayService's own MIME table held the same types for the images it shows.
    for (const extension of OLD_LISTS['shown-image']) expect(mimeTypeIn('shown-image', extension)).toBe(OLD_DECODE_MIME[extension]);
    expect(mimeTypeIn('video-map', 'm4v')).toBe('video/mp4');
  });

  it('says maps take video and decoded images (token art) do not yet', () => {
    expect(extensionsTakenBy('video-map').every((extension) => formatOf(extension)?.kind === 'video')).toBe(true);
    expect(extensionsTakenBy('decoded-image').some((extension) => formatOf(extension)?.kind === 'video')).toBe(false);
    expect(formatOf('gif')?.kind).toBe('animated-image');
  });

  it('reads the extension of a vault path, lower case, and none from a dot in a folder name', () => {
    expect(extensionOf('maps/River.WEBM')).toBe('webm');
    expect(extensionOf('maps.old/river')).toBe('');
    expect(extensionOf('river')).toBe('');
  });
});
