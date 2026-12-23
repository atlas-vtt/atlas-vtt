import { t } from '../i18n';
import { ATLAS_GRAPHICS_HELP_URL } from '../support/communityLinks';
import './no-graphics-message.scss';

/** Shows, in place of the map in `container`, that WebGL could not start, what to turn on, and the page that helps further. */
export function showNoGraphicsMessage(container: HTMLElement): void {
  container.createDiv({ cls: 'atlas-no-graphics' }, (box) => {
    box.createEl('p', { cls: 'atlas-no-graphics__text', text: t('view.noGraphics') });
    const link = box.createEl('a', { cls: 'atlas-no-graphics__link', text: t('view.noGraphicsHelp'), href: ATLAS_GRAPHICS_HELP_URL });
    link.addEventListener('click', (event) => {
      event.preventDefault();
      window.open(ATLAS_GRAPHICS_HELP_URL);
    });
  });
}
