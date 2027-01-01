import { ART_UNITS } from '../../../online/protocol/erasures';
import { erasurePath } from '../../../tokenLooks/erasureMask';
import type { LookBox } from '../../../tokenLooks/lookLayout';
import { isFullTurn, SOFT_END, type ArcCut } from '../../../tokenLooks/overArc';
import type { Composition } from './composedPictures';

/** The side the mask is drawn at, and for strokes narrower than two of its pixels: as large as art is kept. */
const [PLAIN_SIDE, FINE_SIDE] = [512, 1024];
const FINE_RADIUS = (2 * ART_UNITS) / PLAIN_SIDE;

/** Only a hand-trimmed arc needs a mask texture. Its soft ends and inner fade match the portrait's gradients. */
export function overflowMask({ arc, none, full }: ArcCut, frame: LookBox): Composition {
  const longest = Math.max(frame.width, frame.height);
  const geometry = [frame.x, frame.y, frame.width, frame.height, none, full].map(value => (value / longest).toFixed(5));
  return {
    key: `overflow|${geometry.join(',')}|${JSON.stringify(arc)}`,
    frame, resolution: (arc.erasures ?? []).some(([radius = 0]) => radius < FINE_RADIUS) ? FINE_SIDE : PLAIN_SIDE, cutter: null,
    picture(ctx, width, height) {
      const side = Math.max(width, height);
      const scale = side / longest;
      const x = -frame.x * scale;
      const y = -frame.y * scale;
      if (!isFullTurn(arc)) {
        const angle = ((arc.at - arc.width / 2 - 90) * Math.PI) / 180;
        const ends = ctx.createConicGradient(angle, x, y);
        ends.addColorStop(0, 'transparent');
        ends.addColorStop(SOFT_END / 360, 'black');
        ends.addColorStop((arc.width - SOFT_END) / 360, 'black');
        ends.addColorStop(arc.width / 360, 'transparent');
        ctx.fillStyle = ends;
      }
      ctx.fillRect(0, 0, width, height);
      const fade = ctx.createRadialGradient(x, y, none * scale, x, y, full * scale);
      fade.addColorStop(0, 'transparent');
      fade.addColorStop(1, 'black');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.translate(width / 2, height / 2);
      ctx.scale(side / ART_UNITS, side / ART_UNITS);
      ctx.lineCap = ctx.lineJoin = 'round';
      for (const stroke of arc.erasures ?? []) {
        ctx.lineWidth = stroke[0]! * 2;
        ctx.stroke(new Path2D(erasurePath(stroke)));
      }
    },
  };
}
