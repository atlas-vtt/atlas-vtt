import { FuzzySuggestModal, TFile, type App, type FuzzyMatch } from 'obsidian';
import { t } from '../i18n';

/**
 * The PDF picker of the command (plan §8.1): the vault's PDFs, and first "From your computer…",
 * which opens the system's file dialog for a PDF outside the vault, and, where the picker offers it,
 * "Watch a folder…".
 */

const FROM_COMPUTER = Symbol('from-computer');
const WATCH_FOLDER = Symbol('watch-folder');
type Choice = TFile | typeof FROM_COMPUTER | typeof WATCH_FOLDER;

export function isPdfName(name: string): boolean {
  return /\.pdf$/i.test(name);
}

export function isPdfFile(file: { name: string; type: string }): boolean {
  return file.type === 'application/pdf' || isPdfName(file.name);
}

/** Opens the system's file dialog for one PDF; `choose` gets the file. */
export function chooseComputerPdf(host: HTMLElement, choose: (file: File) => void): void {
  const input = host.createEl('input', { type: 'file', attr: { accept: '.pdf,application/pdf' }, cls: 'asi-hidden-input' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.remove();
    if (file) choose(file);
  }, { once: true });
  input.click();
}

/** A row with a title and a hint under it, laid out as Obsidian's own rows with notes, which show the hint as secondary text. */
function withHint(el: HTMLElement, title: string, hint: string): void {
  el.addClass('mod-complex');
  const content = el.createDiv({ cls: 'suggestion-content' });
  content.createDiv({ text: title, cls: 'suggestion-title' });
  content.createDiv({ text: hint, cls: 'suggestion-note' });
}

export class PdfPicker extends FuzzySuggestModal<Choice> {
  constructor(app: App, private readonly onVault: (file: TFile) => void, private readonly onComputer: (file: File) => void, private readonly onWatch: (() => void) | null = null) {
    super(app);
    this.setPlaceholder(t('entry.pickPlaceholder'));
    this.emptyStateText = t('entry.noPdfs');
  }

  getItems(): Choice[] {
    const pdfs = this.app.vault.getFiles().filter((file) => file.extension.toLowerCase() === 'pdf').sort((a, b) => b.stat.mtime - a.stat.mtime);
    const ways: Choice[] = this.onWatch ? [FROM_COMPUTER, WATCH_FOLDER] : [FROM_COMPUTER];
    return [...ways, ...pdfs];
  }

  getItemText(item: Choice): string {
    if (item === FROM_COMPUTER) return t('entry.fromComputer');
    return item === WATCH_FOLDER ? t('entry.watchFolder') : item.path;
  }

  renderSuggestion(match: FuzzyMatch<Choice>, el: HTMLElement): void {
    if (match.item === FROM_COMPUTER) withHint(el, t('entry.fromComputer'), t('entry.fromComputerHint'));
    else if (match.item === WATCH_FOLDER) withHint(el, t('entry.watchFolder'), t('entry.watchFolderHint'));
    else super.renderSuggestion(match, el);
  }

  onChooseItem(item: Choice): void {
    if (item === FROM_COMPUTER) chooseComputerPdf(this.app.workspace.containerEl, this.onComputer);
    else if (item === WATCH_FOLDER) this.onWatch?.();
    else if (item instanceof TFile) this.onVault(item);
  }
}
