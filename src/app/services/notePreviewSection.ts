import { Component, MarkdownRenderer, setIcon, type App, type TFile } from 'obsidian';
import { t } from '../i18n';
import { headingSection, headingSectionMarkdown } from './noteHeadings';

/**
 * Owns section-only previewing for heading links (`Note.md#Heading`) inside `NotePreviewWindow`:
 * renders the slice chosen by `headingSection` (matching Atlas Online) and lazily mounts the
 * footer control that switches between the section and the full editable note.
 */
export class NoteSectionPreview {
  private showingWholeNote: boolean;
  private component: Component | null = null;
  private footer: HTMLElement | null = null;
  private button: HTMLButtonElement | null = null;

  constructor(
    private readonly parent: HTMLElement,
    private readonly onToggle: () => void,
    initialWholeNote: boolean,
  ) {
    this.showingWholeNote = initialWholeNote;
  }

  /**
   * Renders only `header`'s section when the link names an existing heading and the user has not
   * switched to the whole note. Returns `true` when the section was handled (or the load became
   * stale), and `false` when the caller should open the full note leaf instead.
   */
  public async tryRender(
    app: App,
    file: TFile,
    header: string | null,
    contentContainer: HTMLElement,
    isCurrent: () => boolean,
  ): Promise<boolean> {
    const cache = header ? app.metadataCache.getFileCache(file) : null;
    const hasSection = header !== null && cache !== null && headingSection(cache, header) !== null;
    if (hasSection) this.showToggle();
    else this.hideToggle();

    if (!hasSection || this.showingWholeNote || !header) return false;

    const content = await app.vault.read(file);
    if (!isCurrent()) return true;
    const markdown = headingSectionMarkdown(content, app.metadataCache.getFileCache(file), header);
    if (markdown === null) {
      this.hideToggle();
      return false;
    }

    this.unload();
    const component = new Component();
    component.load();
    contentContainer.empty();
    contentContainer.classList.add('atlas-note-preview-content--scrollable');
    const sectionEl = contentContainer.createDiv({ cls: 'markdown-rendered atlas-note-preview-section' });
    await MarkdownRenderer.render(app, markdown, sectionEl, file.path, component);
    if (!isCurrent()) {
      component.unload();
      return true;
    }
    this.component = component;
    return true;
  }

  /** Flips between section-only and whole-note mode and returns whether the whole note is now selected. */
  public toggle(): boolean {
    this.showingWholeNote = !this.showingWholeNote;
    this.unload();
    return this.showingWholeNote;
  }

  public unload(): void {
    this.component?.unload();
    this.component = null;
  }

  private showToggle(): void {
    if (!this.footer || !this.button) {
      this.footer = this.parent.createDiv({ cls: 'atlas-note-preview-footer' });
      this.button = this.footer.createEl('button', { cls: 'atlas-note-preview-whole-note-btn' });
      this.button.type = 'button';
      this.button.onclick = this.onToggle;
    }
    this.button.empty();
    setIcon(
      this.button.createSpan({ cls: 'atlas-note-preview-whole-note-icon' }),
      this.showingWholeNote ? 'fold-vertical' : 'unfold-vertical',
    );
    this.button.createSpan({ text: this.showingWholeNote ? t('preview.showSection') : t('preview.showWholeNote') });
    this.button.setAttribute('aria-pressed', String(this.showingWholeNote));
    this.footer.removeClass('atlas-note-preview-footer--hidden');
  }

  private hideToggle(): void {
    this.footer?.addClass('atlas-note-preview-footer--hidden');
  }
}
