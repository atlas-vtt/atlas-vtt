import { setIcon } from 'obsidian';
import { scrollWithin } from '../../../utils/scrollWithin';
import { WIDGET_ICON_PATHS, WIDGET_ICON_VIEW_BOX } from '../../../types/widgetIcons';
import type { CampaignChoice } from '../campaignChoices.ts';
import type { RulesOwner } from '../tableRules.ts';
import { renderNewCampaign, type NewCampaignActions } from './newCampaign.ts';
import { renderRulesChoice, type RulesChoiceActions } from './rulesChoice.ts';
import { t } from '../../../i18n';

/** The campaigns a table can start on, and the one it would start on now. */
export interface CampaignPick {
  /** Null while the campaigns are not read yet. */
  readonly list: readonly CampaignChoice[] | null;
  /** The chosen campaign's id; null while there is none to choose. */
  readonly chosen: string | null;
  /** What the GM typed into the search; only campaigns whose name holds it show. */
  readonly query: string;
  /** Whose rules the table's maps play by; absent or null where the campaign's and this map's are the same. */
  readonly rules?: RulesOwner | null;
  /** In a vault without campaigns: the name typed for the first one, and what is wrong with it once Start was pressed. */
  readonly name?: string;
  readonly nameError?: string | null;
}

/** What the picker's controls do. */
export interface CampaignPickerActions extends NewCampaignActions, RulesChoiceActions {
  choose(campaignId: string): void;
  /** Keeps what the GM typed, for the next drawing; the picker filters by itself, without one. */
  search(query: string): void;
}

/**
 * The campaign a table would start on: the one the GM picked while it is still there, else the one
 * played most recently.
 */
export function campaignPick(list: readonly CampaignChoice[] | null, picked: string | null, query = ''): CampaignPick {
  const has = (id: string | null): id is string => id !== null && list?.some((campaign) => campaign.id === id) === true;
  const chosen = has(picked) ? picked : list?.[0]?.id ?? null;
  return { list, chosen, query };
}

/** Text compared without case or accents, so "eldritch" finds "Éldritch". */
const folded = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

/** Whether a campaign called `name` shows for `query`: its name holds the query. */
export function matchesQuery(name: string, query: string): boolean {
  return folded(name).includes(folded(query.trim()));
}

function playersText(count: number): string {
  if (count === 0) return t('online.noPlayers');
  return t('online.players', { count });
}

/** The art of a campaign without a world map, as its dashboard card has it: its own tint and a d20. */
function emblem(parent: HTMLElement, hue: number): void {
  const art = parent.createSpan({ cls: 'campaign-emblem atlas-online-campaign__emblem', attr: { 'aria-hidden': 'true' } });
  art.style.setProperty('--campaign-hue', String(hue));
  const svg = art.createSvg('svg', { cls: 'campaign-emblem__icon', attr: { viewBox: WIDGET_ICON_VIEW_BOX, fill: 'currentColor' } });
  svg.createSvg('path', { attr: { d: WIDGET_ICON_PATHS.d20 } });
}

/** The world map's thumbnail; one the window has decoded before shows at once, a new one fades in. */
function thumbnail(parent: HTMLElement, choice: CampaignChoice): void {
  const frame = parent.createSpan({ cls: 'atlas-online-campaign__art', attr: { 'aria-hidden': 'true' } });
  frame.style.setProperty('--campaign-hue', String(choice.hue));
  if (choice.art === null) return emblem(frame, choice.hue);
  const image = frame.createEl('img', { attr: { src: choice.art, alt: '', decoding: 'async', draggable: 'false' } });
  if (image.complete) image.addClass('is-loaded');
  else image.addEventListener('load', () => image.addClass('is-loaded'), { once: true });
  image.addEventListener('error', () => {
    image.remove();
    emblem(frame, choice.hue);
  }, { once: true });
}

/** How many campaigns the list shows before it scrolls; from there on a search stands above it. */
const CAMPAIGNS_SHOWN = 5;

/** The radios the search leaves shown, in order. */
const shownRadios = (group: HTMLElement): HTMLElement[] => [...group.querySelectorAll<HTMLElement>('[role="radio"]:not([hidden])')];

/** Moves the choice among the shown campaigns with the arrow keys, Home and End, as a radio group does; Enter starts. */
function onKey(event: KeyboardEvent, button: HTMLElement, group: HTMLElement, field: HTMLElement | null, actions: CampaignPickerActions): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    return actions.start();
  }
  const radios = shownRadios(group);
  const index = radios.indexOf(button);
  if (field !== null && index === 0 && event.key === 'ArrowUp') {
    event.preventDefault();
    return field.focus();
  }
  const steps: Partial<Record<string, number>> = { ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: radios.length - 1 };
  const next = steps[event.key];
  if (next === undefined) return;
  event.preventDefault();
  const target = radios[Math.max(0, Math.min(radios.length - 1, next))]?.dataset;
  if (target?.campaign === undefined) return;
  // The menu is drawn anew and gives focus back by this key: to the campaign chosen now.
  button.dataset.focusKey = target.focusKey;
  actions.choose(target.campaign);
}

/** The radio of `choice`; `chosen` says the table starts on it. */
function row(group: HTMLElement, choice: CampaignChoice, chosen: boolean, field: HTMLElement | null, actions: CampaignPickerActions): HTMLButtonElement {
  const button = group.createEl('button', {
    cls: ['atlas-online-campaign', ...(chosen ? ['is-chosen'] : [])],
    attr: { type: 'button', role: 'radio', 'aria-checked': String(chosen), tabindex: chosen ? '0' : '-1', 'data-focus-key': `campaign-${choice.id}`, 'data-campaign': choice.id },
  });
  thumbnail(button, choice);
  const text = button.createSpan({ cls: 'atlas-online-campaign__text' });
  const name = text.createSpan({ cls: 'atlas-online-campaign__name' });
  name.createEl('bdi', { text: choice.name });
  text.createSpan({ cls: 'atlas-online-campaign__meta', text: `${choice.activity} · ${playersText(choice.players)}` });
  const tick = button.createSpan({ cls: 'atlas-online-campaign__tick', attr: { 'aria-hidden': 'true' } });
  setIcon(tick, 'check');
  button.addEventListener('click', () => actions.choose(choice.id));
  button.addEventListener('dblclick', () => actions.start());
  button.addEventListener('keydown', (event) => onKey(event, button, group, field, actions));
  return button;
}

/** The search above the campaigns: a magnifier, the field and, once something is typed, a button that clears it. */
function searchField(parent: HTMLElement, query: string): { field: HTMLInputElement; clear: HTMLButtonElement } {
  const frame = parent.createDiv({ cls: 'atlas-online-campaigns__search' });
  setIcon(frame.createSpan({ cls: 'atlas-online-campaigns__search-icon', attr: { 'aria-hidden': 'true' } }), 'search');
  const field = frame.createEl('input', {
    cls: 'atlas-online-campaigns__search-field',
    attr: { type: 'search', placeholder: t('campaign.search'), 'aria-label': t('campaign.search'), spellcheck: 'false', autocomplete: 'off', 'data-focus-key': 'campaign-search' },
  });
  field.value = query;
  const clear = frame.createEl('button', { cls: 'atlas-online-campaigns__search-clear', attr: { type: 'button', 'aria-label': t('online.clearSearch'), tabindex: '-1' } });
  setIcon(clear, 'x');
  return { field, clear };
}

/** The search over `rows`: it hides the campaigns it does not find, and chooses the first one found where the chosen one went. */
function wireSearch({ field, clear }: { field: HTMLInputElement; clear: HTMLButtonElement }, box: HTMLElement, rows: readonly { choice: CampaignChoice; button: HTMLButtonElement }[], pick: CampaignPick, actions: CampaignPickerActions): void {
  const group = box.querySelector<HTMLElement>('[role="radiogroup"]');
  const none = box.createDiv({ cls: 'atlas-online-help atlas-online-campaigns__none', text: t('online.noCampaignMatch') });
  /** Shows the campaigns the search finds, and says so where it finds none. */
  const filter = (): CampaignChoice[] => {
    const found: CampaignChoice[] = [];
    for (const { choice, button } of rows) {
      button.hidden = !matchesQuery(choice.name, field.value);
      if (!button.hidden) found.push(choice);
    }
    none.hidden = found.length > 0;
    clear.hidden = field.value === '';
    return found;
  };
  filter();
  /** The chosen campaign stays while the search finds it, else the first one found takes its place. */
  const search = (): void => {
    actions.search(field.value);
    const found = filter();
    if (group !== null) group.scrollTop = 0;
    const first = found[0];
    if (first !== undefined && !found.some((choice) => choice.id === pick.chosen)) actions.choose(first.id);
  };
  field.addEventListener('input', search);
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (none.hidden) actions.start();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      (group?.querySelector<HTMLElement>('[aria-checked="true"]:not([hidden])') ?? shownRadios(box)[0])?.focus();
    }
  });
  clear.addEventListener('click', () => {
    field.value = '';
    search();
    field.focus();
  });
}

/**
 * The step before a table starts: which campaign it plays. Each campaign shows its world map, name,
 * when it was played and its players; the chosen one is filled and ticked. The list is as tall as its
 * campaigns, up to five; past them it scrolls, and a search above it finds a campaign by its name.
 * Where the chosen one plays by other rules than this map's collection, the choice between the two
 * stands under them. A vault without campaigns gets the field that names the first one.
 */
export function renderCampaignPicker(parent: HTMLElement, pick: CampaignPick, actions: CampaignPickerActions, disabled = false): void {
  const section = parent.createDiv({ cls: 'atlas-online-campaigns' });
  const label = section.createDiv({ cls: 'atlas-online-campaigns__label', text: t('online.campaignLabel') });
  label.id = `${parent.id || 'atlas-online'}-campaigns`;
  const list = pick.list;
  if (list === null) {
    section.createDiv({ cls: 'atlas-online-help atlas-online-campaigns__note', text: t('online.readingCampaigns') });
    return;
  }
  if (list.length === 0) {
    renderNewCampaign(section, label.id, pick, actions, disabled);
    return;
  }
  const search = list.length > CAMPAIGNS_SHOWN ? searchField(section, pick.query) : null;
  const box = section.createDiv({ cls: 'atlas-online-campaigns__box' });
  // Of all campaigns, not of those the search finds: typing never moves the menu.
  box.setCssProps({ '--atlas-online-campaigns-shown': String(Math.min(list.length, CAMPAIGNS_SHOWN)) });
  const group = box.createDiv({ cls: 'atlas-online-campaigns__list', attr: { id: `${label.id}-list`, role: 'radiogroup', 'aria-labelledby': label.id } });
  const rows = list.map((choice) => {
    const button = row(group, choice, choice.id === pick.chosen, search?.field ?? null, actions);
    button.disabled = disabled;
    return { choice, button };
  });
  if (search !== null) {
    search.field.setAttribute('aria-controls', group.id);
    search.field.disabled = disabled;
    wireSearch(search, box, rows, pick, actions);
  }
  renderRulesChoice(section, pick.rules ?? null, actions, disabled);
  // Once drawn: the list is new each time, and starts at its top.
  group.win.requestAnimationFrame(() => {
    const chosen = group.querySelector('.is-chosen:not([hidden])');
    if (chosen !== null) scrollWithin(group, chosen, 'nearest');
  });
}
