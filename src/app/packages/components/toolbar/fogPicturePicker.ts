import { FuzzySuggestModal, setIcon, type App, type FuzzyMatch, type TFile } from 'obsidian';
import { t } from '../../../i18n';
import { showNotice } from '../../../ui/notice';
import { takesExtension } from '../../../utils/assetFormats';

class FogPicturePicker extends FuzzySuggestModal<TFile> {
  constructor(app: App, private readonly pictures: readonly TFile[], private readonly onChoose: (path: string) => void) {
    super(app);
    this.setPlaceholder(t('fog.pickPicture'));
  }

  getItems(): TFile[] {
    return [...this.pictures];
  }

  getItemText(file: TFile): string {
    return file.path;
  }

  renderSuggestion(match: FuzzyMatch<TFile>, el: HTMLElement): void {
    el.addClass('mod-complex', 'atlas-link-choice');
    setIcon(el.createDiv({ cls: 'atlas-link-choice__icon' }), 'image');
    const content = el.createDiv({ cls: 'suggestion-content' });
    content.createDiv({ cls: 'suggestion-title', text: match.item.basename });
    content.createDiv({ cls: 'suggestion-note', text: match.item.parent?.path ?? '' });
  }

  onChooseItem(file: TFile): void {
    this.onChoose(file.path);
  }
}

/** Lets the GM pick an image of the vault as the fog's picture; says so where the vault has none. */
export function pickFogPicture(app: App, onChoose: (path: string) => void): void {
  const pictures = app.vault.getFiles().filter((file) => takesExtension('decoded-image', file.extension));
  if (pictures.length === 0) {
    showNotice(t('fog.noPictures'));
    return;
  }
  new FogPicturePicker(app, pictures, onChoose).open();
}
