import type { Plugin } from 'obsidian';
import { t } from '../i18n';
import type { SessionSummary } from '../book/BookSessions';

/**
 * The resume pill in the status bar (plan §8.1): the newest unfinished book whose panel is not shown,
 * with how far it has read ("Statblocks: Monster Vault 62 %"); a click brings its panel back.
 */
export class StatusPill {
  private readonly el: HTMLElement;
  private shown: SessionSummary | null = null;

  /** `titleOf` names a job's book as the library lists it. */
  constructor(plugin: Plugin, private readonly jobs: { subscribe(listener: () => void): () => void; getSnapshot(): readonly SessionSummary[] }, private readonly openSessionIds: () => Set<string>, private readonly open: (sessionId: string) => void, private readonly titleOf: (job: SessionSummary) => string) {
    this.el = plugin.addStatusBarItem();
    this.el.addClass('asi-importer', 'asi-pill', 'mod-clickable');
    this.el.setAttribute('role', 'button');
    this.el.tabIndex = 0;
    plugin.registerDomEvent(this.el, 'click', () => this.activate());
    plugin.registerDomEvent(this.el, 'keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') this.activate();
    });
    plugin.register(jobs.subscribe(() => this.update()));
    plugin.registerEvent(plugin.app.workspace.on('layout-change', () => this.update()));
    this.update();
  }

  update(): void {
    const open = this.openSessionIds();
    const waiting = this.jobs.getSnapshot().filter((job) => job.pending !== null && !open.has(job.sessionId));
    this.shown = waiting[0] ?? null;
    this.el.toggleClass('is-hidden', !this.shown);
    if (!this.shown) return;
    const file = this.titleOf(this.shown);
    const main = this.shown.pending === 'review' ? t('entry.pillReview', { file }) : t('entry.pill', { file, percent: Math.round(this.shown.share * 100) });
    this.el.setText(waiting.length > 1 ? t('entry.pillMore', { pill: main, count: waiting.length - 1 }) : main);
    this.el.setAttribute('aria-description', t('entry.pillHint'));
  }

  private activate(): void {
    if (this.shown) this.open(this.shown.sessionId);
  }
}
