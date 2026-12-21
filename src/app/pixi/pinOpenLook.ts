import type { NotePin } from '../types';
import { isEncounterFolderLink } from '../links/atlasLinkTargets';
import { pinBookPage } from '../types/pinLinkTypes';
import { t } from '../i18n';

/** What opening `pin` does, as its menus name it: open its book page, note or scene, or roll one of its folder's encounters. */
export function pinOpenLook(pin: Pick<NotePin, 'notePath' | 'link'>): { label: string; icon: string } {
  if (pinBookPage(pin)) return { label: t('preview.openInBook'), icon: 'book-open' };
  return isEncounterFolderLink(pin.notePath)
    ? { label: t('pinMenu.rollEncounter'), icon: 'dices' }
    : { label: t('pinMenu.open'), icon: 'file-text' };
}
