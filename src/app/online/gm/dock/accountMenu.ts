import atlasIconUrl from '../../../assets/brand/atlas-icon.webp';
import { ATLAS_PRICING_URL } from '../../../support/communityLinks';
import type { AccountApi } from '../account/AccountControl.ts';
import { offersPlans, planText, type AccountView } from '../account/accountView.ts';
import type { AccountInfo } from '../account/relayAccount.ts';
import { signInActions, signInPrompt, SIGN_IN_TO_HOST, type SignInActions, type SignInPrompt } from '../account/signInPrompt.ts';
import { openUpdate } from '../../../updates/pluginPages';
import { OUTDATED_TEXT } from '../gmLevel.ts';
import { tableEndText, type LostTable } from '../tableEnd.ts';
import { renderCampaignPicker, type CampaignPick, type CampaignPickerActions } from './campaignPicker.ts';
import { statusLine, textButton, type ButtonKind } from './controls.ts';
import { openMenuBelow } from './dockMenu.ts';
import { NO_CAMPAIGNS } from './panelModel.ts';
import { setIcon } from 'obsidian';
import { t } from '../../../i18n';

/** What the menu's sign-in parts do, and the choice of the table's campaign. */
export interface AccountActions extends CampaignPickerActions, SignInActions {
  /** Opens Atlas's page in Obsidian, where Obsidian installs the update. */
  update(): void;
  /** Opens the plans of Atlas Online on the website, where a GM buys one. */
  openPlans(): void;
}

/** The sign-in actions over the account control; starting and the campaign's choice are the dock's own. */
export function accountActions(account: AccountApi): Omit<AccountActions, 'start' | keyof CampaignPickerActions> {
  return { ...signInActions(account), update: () => openUpdate(), openPlans: () => void window.open(ATLAS_PRICING_URL) };
}

/** The signed-in account at the title's end: a press opens its menu, with the account page and Sign out. */
function accountButton(row: HTMLElement, account: AccountInfo, actions: AccountActions): void {
  const made = row.createEl('button', { cls: 'atlas-online-handle', attr: { type: 'button', 'aria-haspopup': 'menu', 'data-focus-key': 'account' } });
  made.createSpan({ cls: 'atlas-online-handle__name', text: `@${account.handle}` });
  setIcon(made.createSpan({ cls: 'atlas-online-chevron', attr: { 'aria-hidden': 'true' } }), 'chevron-down');
  made.addEventListener('click', () => openMenuBelow([
    { title: t('online.account.open'), icon: 'user-round', run: () => actions.openAccountPage() },
    { title: t('online.signOut'), icon: 'log-out', run: () => actions.signOut() },
  ], made));
}

/** How the last table ended, where the server ended it. */
function lostLine(parent: HTMLElement, lost: LostTable | null): void {
  if (lost !== null) statusLine(parent, { text: tableEndText(lost), tone: 'red' }).setAttribute('role', 'alert');
}

/** The menu's title, with the signed-in account at its end, and, after a table the server ended, the line that says how. */
function intro(layer: HTMLElement, lost: LostTable | null, account: AccountInfo | null, actions: AccountActions): HTMLElement {
  const head = layer.createDiv({ cls: 'atlas-online-text-block' });
  const row = head.createDiv({ cls: 'atlas-online-title-row' });
  row.createDiv({ cls: 'atlas-online-title', text: t('online.play') });
  if (account !== null) accountButton(row, account, actions);
  lostLine(head, lost);
  return head;
}

/** The menu's head while nobody is signed in: Atlas's mark over the title, centred as a sign-in page has it. */
function welcome(layer: HTMLElement, lost: LostTable | null, title: string): HTMLElement {
  const head = layer.createDiv({ cls: 'atlas-online-text-block atlas-online-welcome' });
  head.createEl('img', { cls: 'atlas-online-welcome__mark', attr: { src: atlasIconUrl, alt: '', draggable: 'false' } });
  head.createDiv({ cls: 'atlas-online-title', text: title });
  lostLine(head, lost);
  return head;
}

function help(parent: HTMLElement, text: string): void {
  parent.createDiv({ cls: 'atlas-online-help', text });
}

function button(layer: HTMLElement, text: string, focusKey: string, onClick: () => void, kind: ButtonKind = 'plain'): HTMLButtonElement {
  const made = textButton(layer, text, onClick, kind);
  made.dataset.focusKey = focusKey;
  return made;
}

/** "Get Atlas Online", with Atlas's mark as the updates window has it: the way to the plans. */
function plansButton(parent: HTMLElement, actions: AccountActions, kind: ButtonKind = 'plain'): void {
  const made = button(parent, t('online.getOnline'), 'plans', () => actions.openPlans(), kind);
  made.addClass('atlas-online-plans-button');
  const mark = made.createEl('img', { attr: { src: atlasIconUrl, alt: '', draggable: 'false' } });
  made.prepend(mark);
}

/** The free plan, and the way to a larger one: above Start, which stays the menu's main action. */
function planRow(layer: HTMLElement, account: Extract<AccountView, { kind: 'can-host' }>, actions: AccountActions): void {
  const row = layer.createDiv({ cls: 'atlas-online-plan' });
  row.createSpan({ cls: 'atlas-online-plan__text', text: planText(account.access) });
  plansButton(row, actions);
}

/** The focus key of each sign-in button, by what it does. */
const FOCUS_KEYS: Readonly<Record<keyof SignInActions, string>> = { signIn: 'sign-in', reopenSignIn: 'reopen', cancelSignIn: 'cancel', retry: 'retry', signOut: 'sign-out', openAccountPage: 'account-page' };

/**
 * The shared sign-in in the menu's look: its lines and code under the title, then its buttons. Sign out stands in the
 * account's menu. A GM without a plan gets the way to one: the main action once signed in, else under Sign in.
 */
function renderSignIn(layer: HTMLElement, head: HTMLElement, account: AccountView, prompt: SignInPrompt, actions: AccountActions): void {
  for (const line of prompt.lines) {
    if (line.tone === 'help') help(head, line.text);
    else statusLine(head, { text: line.text, tone: line.tone });
  }
  if (prompt.code !== null) head.createDiv({ cls: 'atlas-online-code', text: prompt.code.text, attr: { 'aria-label': prompt.code.label } });
  const shown = prompt.buttons.filter((made) => made.action !== 'signOut');
  if (shown.length === 0) return;
  const plans = offersPlans(account);
  const foot = layer.createDiv({ cls: ['atlas-online-actions', ...(plans ? ['atlas-online-actions--stacked'] : [])] });
  const plansFirst = plans && account.kind === 'no-access';
  if (plansFirst) plansButton(foot, actions, 'cta');
  for (const { action, label, kind, disabled } of shown) button(foot, label, FOCUS_KEYS[action], () => actions[action](), plansFirst ? 'plain' : kind).disabled = disabled;
  if (plans && !plansFirst) plansButton(foot, actions);
}

/** The menu's last row, whose buttons run concentric with its bottom corners. */
const footRow = (layer: HTMLElement): HTMLElement => layer.createDiv({ cls: 'atlas-online-actions' });

/** In the place of Start while the relay needs a newer Atlas: the reason, and the way to the update. */
function updateFoot(layer: HTMLElement, head: HTMLElement, actions: AccountActions): void {
  statusLine(head, { text: OUTDATED_TEXT, tone: 'red' });
  button(footRow(layer), 'Update', 'update', () => actions.update(), 'cta');
}

/** Start online table: the menu's last control. It waits only while something is being read, which the menu says. */
function startButton(layer: HTMLElement, starting: boolean, enabled: boolean, actions: AccountActions): void {
  const start = button(footRow(layer), starting ? t('online.status.starting') : t('online.command.startTable'), 'start', () => actions.start(), 'cta');
  start.disabled = !enabled || starting;
}

/** Whether the menu greets a GM nobody is signed in for: the sign-in itself, or its wait for the browser. */
const greets = (account: AccountView): boolean => account.kind === 'signed-out' || account.kind === 'waiting';

/**
 * The menu before a table runs: the shared sign-in (`signInPrompt`) until the account may host, then the campaign
 * the table plays (`campaigns`) and Start, where Update stands in while the relay needs a newer Atlas (`outdated`).
 * An account on the free plan finds its plan and the way to the others above Start. `lost` says how the last table
 * ended when the server ended it; a table closed because the account may not host comes with the way to the account
 * page in every state.
 */
export function renderAccountMenu(layer: HTMLElement, account: AccountView, starting: boolean, lost: LostTable | null, actions: AccountActions, outdated = false, campaigns: CampaignPick = NO_CAMPAIGNS): void {
  const signedIn = account.kind === 'can-host' || account.kind === 'no-access' ? account.account : null;
  const head = greets(account)
    ? welcome(layer, lost, account.kind === 'waiting' ? SIGN_IN_TO_HOST : t('online.play'))
    : intro(layer, lost, signedIn, actions);
  if (lost === 'no-access' && account.kind !== 'no-access') button(layer, t('online.account.open'), FOCUS_KEYS.openAccountPage, () => actions.openAccountPage());
  const prompt = signInPrompt(account, { intro: t('online.intro'), unreachable: t('online.account.tablesGoOn') });
  if (prompt !== null) {
    renderSignIn(layer, head, account, prompt, actions);
    if (prompt.startWaits) startButton(layer, starting, false, actions);
    return;
  }
  if (outdated) return updateFoot(layer, head, actions);
  renderCampaignPicker(layer, campaigns, actions, starting);
  if (account.kind === 'can-host' && offersPlans(account)) planRow(layer, account, actions);
  startButton(layer, starting, campaigns.list !== null, actions);
}
