import { Container, Text, TextStyle, type Ticker } from 'pixi.js';
import { cubicBezier, easeOut, EASE_CONTROL_POINTS } from '../../../utils/motion';
import { destroyTree } from '../../utils/destroyTree';
import { CANVAS_FONT, TOKEN_TEXT_RESOLUTION } from '../tokenSizing';

/** In milliseconds. */
const LIFE = { enter: 120, whole: 860, leaveFrom: 540 } as const;
/** In screen pixels: from how far over the token's highest mark it starts, and how far it drifts up. */
const PATH = { start: 16, drift: 26 } as const;
/** It lands a little larger than it stays. */
const LANDING = 0.16;
const easeInOut = cubicBezier(...EASE_CONTROL_POINTS);

/** Damage is warm and healing green, whatever colour the bar has: the sign says it as well. */
const INK = { hurt: 0xff6b66, healed: 0x4ade80 } as const;
const styles = new Map<number, TextStyle>();

function deltaStyle(fill: number): TextStyle {
  let style = styles.get(fill);
  if (!style) {
    style = new TextStyle({
      fontFamily: CANVAS_FONT, fontSize: 18, fontWeight: '700', fill,
      stroke: { color: 0x0c0c0e, alpha: 0.85, width: 2, join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.7, blur: 5, distance: 1, angle: Math.PI / 2 },
      padding: 8,
    });
    styles.set(fill, style);
  }
  return style;
}

/**
 * What a token's hit points just lost or won, rising from over its head ("-7") and gone within a second.
 * Blows in quick succession add up in the one number, which lands anew with each. It keeps one size
 * on screen. Whoever may see a token's hit points sees it, the game master and players alike.
 */
export class ValueDelta {
  readonly view = new Container({ label: 'valueDelta', eventMode: 'none', visible: false });
  private readonly text = new Text({ text: '', anchor: 0.5, resolution: TOKEN_TEXT_RESOLUTION, autoGenerateMipmaps: true });
  private sum = 0;
  private age = 0;
  private running = false;

  constructor(private readonly ticker: Ticker | null, private readonly pixel: () => number, private readonly crown: () => number) {
    this.view.addChild(this.text);
  }

  /** Shows a change by `amount` as written on the sheet; `hurt` says whether it was one for the worse. */
  add(amount: number, hurt: boolean): void {
    if (!this.ticker || amount === 0) return;
    // One against the other starts over: "-7" then "+3" are two things that happened
    this.sum = this.running && Math.sign(this.sum) === Math.sign(amount) ? this.sum + amount : amount;
    this.text.style = deltaStyle(hurt ? INK.hurt : INK.healed);
    this.text.text = this.sum > 0 ? `+${this.sum}` : `\u2212${-this.sum}`;
    this.age = 0;
    this.view.visible = true;
    this.pose();
    if (!this.running) this.ticker.add(this.step);
    this.running = true;
  }

  /** Takes it away at once. */
  clear(): void {
    if (!this.running) return;
    this.running = false;
    this.view.visible = false;
    this.ticker?.remove(this.step);
  }

  destroy(): void {
    this.clear();
    destroyTree(this.view);
  }

  private readonly step = (ticker: Ticker): void => {
    this.age += ticker.elapsedMS;
    if (this.age >= LIFE.whole) this.clear();
    else this.pose();
  };

  private pose(): void {
    const entered = easeOut(this.age / LIFE.enter);
    const left = easeInOut((this.age - LIFE.leaveFrom) / (LIFE.whole - LIFE.leaveFrom));
    const pixel = this.pixel();
    this.view.alpha = 1 - left;
    this.view.scale.set(pixel * (1 + LANDING * (1 - entered)));
    this.view.position.y = -this.crown() - (PATH.start + PATH.drift * easeOut(this.age / LIFE.whole)) * pixel;
  }
}
