import { AbstractInputSuggest, TFolder, type App } from 'obsidian';

/** The vault's folders as the folder field's suggestions; picking one fills the field. */
export class FolderSuggest extends AbstractInputSuggest<TFolder> {
  constructor(app: App, private readonly input: HTMLInputElement, private readonly onPick: (path: string) => void) {
    super(app, input);
  }

  protected getSuggestions(query: string): TFolder[] {
    const lower = query.toLocaleLowerCase();
    return this.app.vault.getAllLoadedFiles()
      .filter((file): file is TFolder => file instanceof TFolder && !file.isRoot() && file.path.toLocaleLowerCase().includes(lower))
      .slice(0, 50);
  }

  renderSuggestion(folder: TFolder, el: HTMLElement): void {
    el.setText(folder.path);
  }

  selectSuggestion(folder: TFolder): void {
    this.input.value = folder.path;
    this.onPick(folder.path);
    this.close();
  }
}
