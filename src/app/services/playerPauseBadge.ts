import { t } from '../i18n';
import { tableControlsStore } from '../stores/tableControlsStore';
import type { PlayerOverlay } from './PlayerSceneOverlay';

/**
 * The badge at the top left of the player window that tells the table play stands still: while the GM
 * paused it, and while the window holds a frame because the GM works on another scene. A window the GM
 * only froze shows none, for play goes on in it.
 */
export class PlayerPauseBadge implements PlayerOverlay {
  private element: HTMLElement | null = null;
  private held = false;
  private readonly stopFollowing = tableControlsStore.subscribe(() => this.update());

  mount(parent: HTMLElement): void {
    this.element = parent.createDiv();
    this.element.id = 'atlas-player-freeze-indicator';
    const icon = this.element.createSvg('svg', { attr: {
      width: 16,
      height: 16,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    } });
    // Lucide's pause
    icon.createSvg('rect', { attr: { x: 14, y: 4, width: 4, height: 16, rx: 1 } });
    icon.createSvg('rect', { attr: { x: 6, y: 4, width: 4, height: 16, rx: 1 } });
    this.element.createSpan({ text: t('player.paused') });
    this.update();
  }

  present(): void {
    this.held = false;
    this.update();
  }

  hold(): void {
    this.held = true;
    this.update();
  }

  destroy(): void {
    this.stopFollowing();
  }

  private update(): void {
    if (this.element) this.element.style.display = this.held || tableControlsStore.getState().paused ? 'flex' : 'none';
  }
}
