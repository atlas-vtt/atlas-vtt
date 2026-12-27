/** Public Atlas pages linked from the changelog, the settings tab and the welcome wizard. */
export const ATLAS_GITHUB_URL = 'https://github.com/atlas-vtt/atlas-vtt';
export const ATLAS_DISCORD_URL = 'https://discord.gg/p8unR7zQVr';
/** The guides, shown in the map view's documentation panel. */
export const ATLAS_DOCS_URL = 'https://atlas-vtt.dev/docs';
/** What to do where Atlas cannot draw maps for want of graphics acceleration (WebGL). */
export const ATLAS_GRAPHICS_HELP_URL = 'https://atlas-vtt.dev/docs/reference/graphics';
export const ATLAS_PATREON_URL = 'https://www.patreon.com/cw/atlas_vtt';
export const ATLAS_WEBSITE_URL = 'https://atlas-vtt.dev';
/** Every release's notes; Atlas bundles only the recent ones. */
export const ATLAS_CHANGELOG_URL = 'https://atlas-vtt.dev/changelog';
/** The Atlas plugin for Stream Deck: its page on the website, with the download and how to set it up. */
export const ATLAS_STREAM_DECK_URL = 'https://atlas-vtt.dev/stream-deck';
/** Online play: what it is and how to join the closed beta. */
export const ATLAS_ONLINE_URL = 'https://atlas-vtt.dev/online';
/** The plans of Atlas Online and their prices, where a GM buys one. */
export const ATLAS_PRICING_URL = 'https://atlas-vtt.dev/pricing';

/** One guide of the documentation, by its path under it, such as `guides/dice`. */
export function atlasGuideUrl(path: string): string {
  return `${ATLAS_DOCS_URL}/${path}`;
}
