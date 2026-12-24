import { MapButton, type MapButtonGlyph } from '../MapButton';
import { HandleHitArea } from '../utils/handleHitArea';
import { RESIZE_HANDLE_REACH, RESIZE_HANDLE_SIZE, TOKEN_HANDLE_LABEL } from './tokenSizing';

/** A handle on a selected token's ring (resize, rotate) that comes forward under the pointer and stays so while `held`. */
export function createTokenHandle(glyph: MapButtonGlyph, cursor: string, held: () => boolean): MapButton {
  const handle = new MapButton(glyph, RESIZE_HANDLE_SIZE / 2);
  handle.label = TOKEN_HANDLE_LABEL;
  handle.eventMode = 'static';
  handle.cursor = cursor;
  // Close to its disc for a mouse, so the handle never blocks its token; a finger reaches further where the token is not nearer
  handle.hitArea = new HandleHitArea(handle, RESIZE_HANDLE_REACH, TOKEN_HANDLE_LABEL);
  handle.on('pointerover', () => handle.setEmphasised(true));
  handle.on('pointerout', () => {
    if (!held()) handle.setEmphasised(false);
  });
  return handle;
}
