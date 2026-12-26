import { Graphics, type Ticker } from 'pixi.js';
import { mixColor } from '../../../styles/designTokens';
import { canvasBadgeColors, isDarkTheme } from '../../utils/canvasBadgeColors';
import { CriticalSpring } from '../../utils/criticalSpring';

/**
 * How a gauge answers a change, in seconds. The fill itself is there at once, since it is what the GM
 * reads; what was lost or won stays to be seen a little longer.
 */
const MOTION = {
  /** The light runs over what was won. */
  sweep: 0.42,
  /** What was lost stands still this long after the last loss, then closes up. */
  hold: 0.2,
  close: 0.34,
  /** The flash over what was lost, or won, cools down. */
  cool: 0.46,
  /** A lost point goes out where it stood. */
  fade: 0.5,
  /** The number comes back from its beat. */
  beat: 0.36,
  /** A longer frame than this (a tab that slept) counts as this long. */
  longestStep: 0.1,
} as const;

/** The light of a change on a dark theme. */
const LIGHT = 0xffffff;
/** Lost: a share of its colour, the rest white on a dark theme and slate on a light one, where it must not go on in the colour of the fill before it: hot at first, then calmer. */
const LOST = { dark: { from: 0xffffff, hot: 0.15, shade: 0.58 }, light: { from: 0x475569, hot: 0.1, shade: 0.45 }, alpha: 0.92, flash: 0.08 } as const;
/** What is lost is a thin line past a small gap: only what is left is as thick as the gauge, or it would read as still there. */
const THIN = { thickness: 0.4, gap: 0.016 } as const;
/**
 * With a number across the gauge, a line would strike it out and white or slate would swallow its digits:
 * there what is lost is as thick as the gauge, in its own colour from the start, and fades to this. And
 * the light over what is won is this much weaker.
 */
const NUMBERED = { hot: 0.62, shade: 0.94, faint: 0.5, light: 0.68 } as const;
/** Won: lit until the light has run over it, with a bright front that trails off behind and a sheen that cools. */
const WON = { dark: { ahead: 0.36, behind: 0.2, front: 0.85, point: 0.75 }, light: { ahead: 0, behind: 0.08, front: 0.36, point: 0.24 } } as const;
/** The trail of the light's front, as a share of the gauge, and the slices it fades in. */
const TRAIL = { share: 0.13, slices: 14 } as const;
/** The front goes out as it arrives: from here on, of the flash's heat, it fades with it. */
const FRONT_COOLS = 0.25;
/** Width of the end mark, as a share of the gauge: a pixel and a half on a selected token's. */
const END_MARK = 0.012;
const END_MARK_ALPHA = 0.62;
/** Beside a number it must not read as one of its digits. */
const END_MARK_QUIET = 0.28;
/** The most of a fill it may take: what little is left still shows its colour. */
const END_MARK_MOST = 0.3;

/** Paints the part of a gauge between two shares of it (0 to 1), `thickness` of the gauge's own (0 to 1) about its middle line. */
export type GaugePainter = (g: Graphics, from: number, to: number, color: number, alpha: number, thickness?: number) => void;

/** Paints the edge alone of each point between two shares of a gauge that is filled in `color`: a point that was just spent. */
export type ShellPainter = (g: Graphics, from: number, to: number, color: number, alpha: number) => void;

export interface GaugeReading {
  /** 0 to 1; anything else is held inside, and what is no number is empty. */
  readonly share: number;
  readonly color: number;
  /** What a part that is lost is seen in. */
  readonly lost: number;
  /** The gauge is divided into its points: they light up and go out one by one, in place. */
  readonly points: boolean;
  /** A mark at the end of a fill that its colour alone does not tell from the empty part; null for none. */
  readonly endMark?: number | null;
}

const clampShare = (share: number): number => (Number.isFinite(share) ? Math.max(0, Math.min(1, share)) : 0);

/**
 * The coloured part of a resource's gauge, bar or wheel, and how it answers a change.
 *
 * The fill is where and what it is from the first frame, in extent and colour, so the gauge never says
 * another thing than its number. What was lost flashes past its end, stands for a beat and closes up;
 * over what was won a light runs to the new end. A gauge of few points moves no edge: a lost point goes
 * out as an empty shell, a won one lights up. Every value runs on a spring that takes a new target up
 * from where it is, so blow after blow, or a button pressed again and again, is one motion and never
 * starts over. It steps only while something moves.
 */
export class GaugeFill {
  readonly view = new Graphics();
  /** Where what was lost ends. */
  private readonly lost = new CriticalSpring(0, 0, MOTION.close);
  /** How far the light over what was won has come. */
  private readonly front = new CriticalSpring(0, 0, MOTION.sweep);
  /** How hot the flash over what was lost or won still is, 1 to 0. */
  private readonly heat = new CriticalSpring(0, 0, MOTION.cool);
  /** What is left of points that go out, 1 to 0. */
  private readonly embers = new CriticalSpring(0, 0, MOTION.fade);
  private readonly beat = new CriticalSpring(0, 0, MOTION.beat);
  private reading: GaugeReading | null = null;
  /** Where the part won last begins; null after a loss. */
  private wonFrom: number | null = null;
  private hold = 0;
  /** Width of the end mark, as a share of the gauge; a bar over the map, which is smaller on screen, asks for more. */
  markWidth: number = END_MARK;
  /** How far a number lies across the gauge, 0 to 1 (`NUMBERED`). */
  numbered = 0;
  private stepping = false;

  /** `onBeat` hears 1 at a change and then down to 0, for the number beside the gauge; without a ticker every change is instant. */
  constructor(private readonly paint: GaugePainter, private readonly shell: ShellPainter, private readonly ticker: Ticker | null, private readonly onBeat?: (beat: number) => void) {}

  /** Shows `reading`; `animate` lets the change be seen. */
  set(reading: GaugeReading, animate: boolean): void {
    const next = { ...reading, share: clampShare(reading.share) };
    const before = this.reading;
    this.reading = next;
    if (!before || !animate || !this.ticker) {
      this.settle();
      return;
    }
    if (next.share !== before.share) {
      if (next.share < before.share) this.lose(before.share, next.share);
      else this.win(before.share, next.share);
      this.heat.jumpTo(1);
      this.heat.target = 0;
      this.beat.jumpTo(1);
      this.beat.target = 0;
      this.onBeat?.(1);
      this.start();
    }
    this.draw();
  }

  /** Paints it again where its gauge has moved or changed shape. */
  repaint(): void {
    this.draw();
  }

  destroy(): void {
    this.stop();
  }

  private lose(from: number, to: number): void {
    this.lost.jumpTo(Math.max(this.lost.value, from));
    this.lost.target = to;
    this.wonFrom = null;
    this.hold = MOTION.hold;
    this.embers.jumpTo(1);
    this.embers.target = 0;
  }

  private win(from: number, to: number): void {
    this.lost.jumpTo(0);
    if (this.wonFrom === null) {
      this.wonFrom = from;
      this.front.jumpTo(from);
    }
    this.front.target = to;
  }

  private settle(): void {
    this.stop();
    this.lost.jumpTo(0);
    this.wonFrom = null;
    this.heat.jumpTo(0);
    if (!this.beat.settled) this.onBeat?.(0);
    this.beat.jumpTo(0);
    this.draw();
  }

  private readonly step = (ticker: Ticker): void => {
    const seconds = Math.min(ticker.elapsedMS / 1000, MOTION.longestStep);
    const points = this.reading?.points ?? false;
    this.hold = Math.max(0, this.hold - seconds);
    for (const spring of [this.front, this.heat]) spring.step(seconds);
    if (points) this.embers.step(seconds);
    else if (this.hold === 0) this.lost.step(seconds);
    if (!this.beat.settled) {
      const beat = this.beat.step(seconds);
      this.onBeat?.(beat);
    }
    const gone = points ? this.embers.settled : this.hold === 0 && this.lost.settled;
    if (gone) this.lost.jumpTo(0);
    if (gone && [this.front, this.heat, this.beat].every(({ settled }) => settled)) {
      this.wonFrom = null;
      this.stop();
    }
    this.draw();
  };

  private start(): void {
    if (this.stepping) return;
    this.stepping = true;
    this.ticker?.add(this.step);
  }

  private stop(): void {
    if (!this.stepping) return;
    this.stepping = false;
    this.ticker?.remove(this.step);
  }

  private drawLost(view: Graphics, reading: GaugeReading, lost: number, heat: number): void {
    const numbered = this.numbered > 0.5;
    const { from, hot, shade } = numbered ? { ...NUMBERED, from: LIGHT } : LOST[isDarkTheme() ? 'dark' : 'light'];
    const color = mixColor(from, reading.lost, shade + (hot - shade) * heat);
    const alpha = (LOST.alpha + LOST.flash * heat) * (numbered ? NUMBERED.faint + (1 - NUMBERED.faint) * heat : 1);
    this.paint(view, reading.share + (reading.share > 0 ? Math.min(THIN.gap, (lost - reading.share) / 3) : 0), lost, color, alpha, numbered ? 1 : THIN.thickness);
  }

  private draw(): void {
    const { view, reading, paint } = this;
    if (view.destroyed || !reading) return;
    const { share, color, points, endMark } = reading;
    view.clear();
    const heat = this.heat.value;
    const lost = clampShare(this.lost.value);
    if (lost > share) {
      if (points) this.shell(view, share, lost, color, this.embers.value);
      else this.drawLost(view, reading, lost, heat);
    }
    if (share > 0) paint(view, 0, share, color, 1);
    if (endMark != null && share > 0 && share < 1) paint(view, share - Math.min(this.markWidth, share * END_MARK_MOST), share, endMark, END_MARK_ALPHA + (END_MARK_QUIET - END_MARK_ALPHA) * this.numbered);
    if (this.wonFrom === null) return;
    // White is light on a dark theme; on a pale one it would empty what was won, which darkens instead
    const dark = isDarkTheme();
    const light = dark ? LIGHT : canvasBadgeColors().stroke;
    const won = WON[dark ? 'dark' : 'light'];
    const strength = 1 + (NUMBERED.light - 1) * this.numbered;
    if (points) {
      paint(view, this.wonFrom, share, light, won.point * heat * strength);
      return;
    }
    const front = Math.min(share, clampShare(this.front.value));
    if (front > this.wonFrom) paint(view, this.wonFrom, front, light, won.behind * heat * strength);
    if (front >= share) return;
    if (won.ahead > 0) paint(view, front, share, light, won.ahead * strength);
    for (let i = 0; i < TRAIL.slices; i++) {
      const to = front - (TRAIL.share * i) / TRAIL.slices;
      const from = Math.max(this.wonFrom, to - TRAIL.share / TRAIL.slices);
      if (to > from) paint(view, from, to, light, won.front * strength * Math.min(1, heat / FRONT_COOLS) * (1 - i / TRAIL.slices) ** 2);
    }
  }
}
