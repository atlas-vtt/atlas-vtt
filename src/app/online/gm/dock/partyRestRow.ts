import { setIcon } from 'obsidian';
import { textButton } from './controls.ts';
import type { PartyRestActions, PartyRestFacts } from './partyRestModel.ts';
import { t } from '../../../i18n';

/** The rest the GM is about to call: which, and who is left out. Kept apart from the DOM, which every redraw replaces. */
interface Draft {
  readonly rest: string;
  readonly left: ReadonlySet<string>;
}

const drafts = new WeakMap<HTMLElement, Draft>();

/** A row of one button per rest the party's sheets offer, the chosen one marked. */
function restChoice(parent: HTMLElement, options: PartyRestFacts['options'], chosen: string, choose: (rest: string) => void): void {
  const row = parent.createDiv({ cls: 'atlas-online-rest__choice', attr: { role: 'radiogroup', 'aria-label': t('online.rest.party') } });
  for (const { name } of options) {
    const button = textButton(row, name, () => choose(name), 'ghost');
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(name === chosen));
    button.toggleClass('is-active', name === chosen);
    button.dataset.focusKey = `rest:${name}`;
  }
}

/** Who rests: a tick per character whose sheet offers the rest. */
function whoRests(parent: HTMLElement, characters: readonly { readonly key: string; readonly name: string }[], left: ReadonlySet<string>, toggle: (key: string) => void): void {
  const list = parent.createDiv({ cls: 'atlas-online-rest__who' });
  for (const { key, name } of characters) {
    const label = list.createEl('label', { cls: 'atlas-online-rest__character' });
    const box = label.createEl('input', { type: 'checkbox', attr: { 'data-focus-key': `rests:${key}` } });
    box.checked = !left.has(key);
    box.addEventListener('change', () => toggle(key));
    label.createEl('bdi', { text: name });
  }
}

/**
 * A rest for the party, under the players: a button while none is called, then which rest and who
 * takes it, and while players still choose, whom it waits for, with the way to rest them as they are
 * and to let the call go. Nothing where no sheet at the table offers a rest.
 */
export function renderPartyRest(layer: HTMLElement, { options, call }: PartyRestFacts, actions: PartyRestActions, redraw: () => void): void {
  const set = (draft: Draft | null): void => {
    if (draft === null) drafts.delete(layer);
    else drafts.set(layer, draft);
    redraw();
  };
  if (call !== null) {
    drafts.delete(layer);
    const row = layer.createDiv({ cls: 'atlas-online-confirm atlas-online-rest', attr: { role: 'status' } });
    row.createSpan({ cls: 'atlas-online-confirm__text', text: t('online.rest.waiting', { rest: call.name, names: call.waiting.join(', ') }) });
    textButton(row, t('online.rest.finish'), () => actions.finishRest(), 'plain').dataset.focusKey = 'rest-finish';
    const end = row.createEl('button', { cls: 'atlas-online-icon-button', attr: { type: 'button', 'aria-label': t('online.cancel'), 'data-focus-key': 'rest-end' } });
    setIcon(end, 'x');
    end.addEventListener('click', () => actions.endRest());
    return;
  }
  const [first] = options;
  if (first === undefined) return void drafts.delete(layer);
  const draft = drafts.get(layer);
  if (draft === undefined) {
    // Beside "Add player" where that row stands, else on a row of its own
    const row = layer.querySelector<HTMLElement>('.atlas-online-add-player') ?? layer.createDiv({ cls: 'atlas-online-add-player' });
    textButton(row, t('online.rest.party'), () => set({ rest: first.name, left: new Set() }), 'ghost').dataset.focusKey = 'party-rest';
    return;
  }
  const option = options.find(({ name }) => name === draft.rest) ?? first;
  const chosen = option.characters.filter(({ key }) => !draft.left.has(key));
  const block = layer.createDiv({ cls: 'atlas-online-rest atlas-online-rest--draft', attr: { role: 'group', 'aria-label': t('online.rest.party') } });
  block.createDiv({ cls: 'atlas-online-group-label', text: t('online.rest.party') });
  restChoice(block, options, option.name, (rest) => set({ ...draft, rest }));
  whoRests(block, option.characters, draft.left, (key) => {
    const left = new Set(draft.left);
    if (!left.delete(key)) left.add(key);
    set({ ...draft, left });
  });
  const answers = block.createDiv({ cls: 'atlas-online-rest__answers' });
  textButton(answers, t('online.cancel'), () => set(null), 'ghost').dataset.focusKey = 'rest-cancel';
  const start = textButton(answers, t('online.rest.start'), () => {
    set(null);
    actions.startRest(option.name, chosen.map(({ key }) => key));
  }, 'cta');
  start.dataset.focusKey = 'rest-start';
  start.disabled = chosen.length === 0;
  start.addClass('atlas-online-corner-button');
}
