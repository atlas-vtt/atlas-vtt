import { t } from '../../../i18n';

/** What the field for the first campaign does. */
export interface NewCampaignActions {
  /** Keeps what the GM typed, for the next drawing. */
  typeName(name: string): void;
  /** Starts the table: on the chosen campaign, or on the one named here. */
  start(): void;
}

/**
 * The campaign step in a vault without campaigns: the name of the first one, which Start (or Enter)
 * makes. A Start without a usable name comes back here with what is missing, the field in focus.
 */
export function renderNewCampaign(parent: HTMLElement, labelId: string, typed: { readonly name?: string; readonly nameError?: string | null }, actions: NewCampaignActions, disabled: boolean): void {
  const error = typed.nameError ?? null;
  const field = parent.createEl('input', {
    cls: 'atlas-online-new-campaign',
    attr: { type: 'text', placeholder: t('campaign.nameLabel'), 'aria-labelledby': labelId, 'aria-invalid': String(error !== null), autocomplete: 'off', 'data-focus-key': 'campaign-name' },
  });
  field.value = typed.name ?? '';
  field.disabled = disabled;
  field.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    actions.start();
  });
  const note = parent.createDiv({ cls: 'atlas-online-help atlas-online-campaigns__note', text: error ?? t('online.noCampaigns'), attr: { id: `${labelId}-note` } });
  field.setAttribute('aria-describedby', note.id);
  field.addEventListener('input', () => {
    actions.typeName(field.value);
    // What was missing is being typed: the field is not drawn anew for it, so the caret stays.
    field.setAttribute('aria-invalid', 'false');
    note.removeClass('is-error');
    note.removeAttribute('role');
    note.setText(t('online.noCampaigns'));
  });
  if (error === null) return;
  note.addClass('is-error');
  note.setAttribute('role', 'alert');
  field.win.requestAnimationFrame(() => field.focus({ preventScroll: true }));
}
