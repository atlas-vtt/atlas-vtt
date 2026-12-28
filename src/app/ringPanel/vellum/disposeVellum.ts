import { disposeRingMeasurer } from '../import/ringMeasurer';
import { forgetArtReadings } from './artReadings';
import { forgetQuickVellums } from './cardVellum';
import { revokeLetGoUrls } from './shownUrls';

/** Stops vellum work still queued and revokes every picture it made: Atlas unloads, its cards with it. */
export function disposeVellumPictures(): void {
  forgetArtReadings();
  forgetQuickVellums();
  revokeLetGoUrls();
}

/** What the ring panel keeps beyond its windows (the opening finder, the vellums), let go as Atlas unloads. */
export function disposeRingPanel(): void {
  disposeRingMeasurer();
  disposeVellumPictures();
}
