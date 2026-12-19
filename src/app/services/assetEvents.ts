/**
 * The workspace event Atlas triggers when its asset index changed, so open asset lists read it again. Its name is
 * public: tools outside Atlas trigger it too, so it never changes.
 */
export const REFRESH_ASSETS = 'atlas-vtt:refresh-assets';

/** The workspace event Atlas triggers, with the collection's id, when a collection's settings changed. */
export const COLLECTION_SETTINGS_CHANGED = 'atlas-vtt:collection-settings-changed';
