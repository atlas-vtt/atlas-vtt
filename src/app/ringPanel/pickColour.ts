const PICKER_CLASS = 'atlas-colour-pick';

/**
 * Opens the system's colour picker (as Obsidian's own colour settings do) and tells the colour once it is
 * chosen, when the picker closes; nothing where it was cancelled.
 */
export function pickColour(doc: Document, initial: string | null | undefined, onPick: (colour: string) => void): void {
  // A picker closed without `change` or `cancel` (some systems send neither) is taken away by the next one.
  for (const stale of doc.body.querySelectorAll(`:scope > .${PICKER_CLASS}`)) stale.remove();
  const input = doc.body.createEl('input', { type: 'color', cls: ['atlas-hidden-file-input', PICKER_CLASS] });
  input.value = initial && /^#[0-9a-f]{6}$/i.test(initial) ? initial : '#ffffff';
  input.addEventListener('change', () => {
    input.remove();
    onPick(input.value);
  });
  input.addEventListener('cancel', () => input.remove());
  input.click();
}
