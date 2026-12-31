import type { Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/**
 * The network that finds a figure in a painted scene (`src/cutOut/figure/`): `virtual:asi-figure-model` exports its
 * weights, gzipped and base64-encoded, so the plugin has them without loading anything.
 *
 * `models/figure.bin` holds the weights of HQ-SAM light (`sam_hq_vit_tiny.pth`, SHA-256
 * 0f32c075ccdd870ae54db2f7630e7a0878ede5a2b06d05d6fe02c65a82fb7196, https://huggingface.co/lkeab/hq-sam), which are
 * those of MobileSAM and a finer mask's. Batch norms are folded into the convolutions before them. Matrices are rounded
 * to whole steps, 0.4 of a row's root mean square wide in the image half and 0.5 in the mask half (small matrices to 8
 * bits), each error handed on to the weights not yet rounded (GPTQ, Frantar et al. 2022). The small whole numbers are
 * what gzip makes small: 41 MB of weights become 5. `src/cutOut/figure/network/figureModel.ts` describes the file.
 */
const MODEL_FILE = 'models/figure.bin';
/** Another file under the same name fails the build. */
const MODEL_SHA256 = '96bf5179dd3cca676c11283c094e18defb4fda6d9986838604221e9fc228fac7';

const VIRTUAL_ID = 'virtual:asi-figure-model';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function readFigureModel(): Uint8Array {
  const bytes = new Uint8Array(readFileSync(path.join(PLUGIN_ROOT, MODEL_FILE)));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== MODEL_SHA256) throw new Error(`${MODEL_FILE} is not the model named in figureModel.mts (SHA-256 ${sha256}).`);
  return bytes;
}

export function figureModelBundle(): Plugin {
  let payload: string | null = null;
  return {
    name: 'asi-figure-model',
    enforce: 'pre',
    resolveId(id): string | null {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id): string | null {
      if (id !== RESOLVED_ID) return null;
      payload ??= `export const FIGURE_MODEL_GZIP_BASE64 = ${JSON.stringify(gzipSync(readFigureModel(), { level: 9 }).toString('base64'))};`;
      return payload;
    },
  };
}
