import { FuzzySuggestModal, setIcon, type App, type FuzzyMatch, type TFile } from 'obsidian';
import { showNotice } from './notice';
import { takesExtension } from '../utils/assetFormats';
import './vault-picture-picker.scss';

class VaultPicturePicker extends FuzzySuggestModal<TFile> {
  constructor(app: App, private readonly pictures: readonly TFile[], placeholder: string, private readonly onChoose: (path: string) => void) {
    super(app);
    this.containerEl.addClass('atlas-vault-picture-picker');
    this.setPlaceholder(placeholder);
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

/** Lets the GM pick an image of the vault, searched by its path; says `none` where the vault has no images. */
export function pickVaultPicture(app: App, texts: { placeholder: string; none: string }, onChoose: (path: string) => void): void {
  const pictures = app.vault.getFiles().filter((file) => takesExtension('decoded-image', file.extension));
  if (pictures.length === 0) {
    showNotice(texts.none);
    return;
  }
  new VaultPicturePicker(app, pictures, texts.placeholder, onChoose).open();
}
