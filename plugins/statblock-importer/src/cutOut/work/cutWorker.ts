import { toImageBitmap } from '../../worker/imageBitmap';
import { cutFromPaper, settleEdges } from '../edges';
import { createFigureFinder } from '../figure/figureFinder';
import { inlinedFigureModel } from '../figure/inlinedFigureModel';
import { CutHost } from './CutHost';
import type { CutAnswerMessage, CutRequestMessage } from './cutProtocol';
import { encodeSquare } from './encodeSquare';
import { PointHost } from './PointHost';

/** Entry of the worker that cuts figures out of page art. Bundled inline into main.js and started with the first cut. */

const finder = createFigureFinder({ loadModel: inlinedFigureModel });

const points = new PointHost({ pointed: (image, at, print) => finder.pointed(image, at, print), paper: cutFromPaper });

const host = new CutHost({
  prepare: (bare, framed, print, seen) => finder.prepare(bare, framed, print, seen && points.seen(seen, bare)),
  paper: cutFromPaper,
  settle: settleEdges,
  toBitmap: async (image) => ({ width: image.width, height: image.height, bitmap: await toImageBitmap(image), rgba: null }),
  encode: encodeSquare,
});

function reply(message: CutAnswerMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

// One after the other: each cut takes a whole core or the graphics card.
let queue: Promise<void> = Promise.resolve();

self.addEventListener('message', ({ data: { id, request } }: MessageEvent<CutRequestMessage>) => {
  queue = queue.then(async () => {
    try {
      const answer = await ('look' in request ? points.answer(request) : host.answer(request));
      const transfer: Transferable[] = answer.kind === 'token' && answer.pictures ? [answer.pictures.image, answer.pictures.whole.image] : answer.kind === 'figure' && answer.figure?.bitmap ? [answer.figure.bitmap] : [];
      reply({ id, answer }, transfer);
    } catch (error: unknown) {
      reply({ id, answer: { kind: 'failed', message: error instanceof Error ? error.message : String(error) } });
    }
  });
});
