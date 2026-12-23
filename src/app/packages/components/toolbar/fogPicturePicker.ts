import type { App } from 'obsidian';
import { t } from '../../../i18n';
import { pickVaultPicture } from '../../../ui/vaultPicturePicker';

/** Lets the GM pick an image of the vault as the fog's picture; says so where the vault has none. */
export function pickFogPicture(app: App, onChoose: (path: string) => void): void {
  pickVaultPicture(app, { placeholder: t('fog.pickPicture'), none: t('fog.noPictures') }, onChoose);
}
