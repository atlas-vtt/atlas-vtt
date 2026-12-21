import { createHash } from 'node:crypto';
import { TEMPLATE_FORMAT, TEMPLATE_VERSION, type StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import { loadMupdf } from '../../src/source/mupdfLoader';
import type { OpenResult } from '../../src/worker/protocol';
import { WorkerHost } from '../../src/worker/workerHost';
import { makeBook, type ExpectedStatblock } from '../fixtures/pdf/makeBook';

/** The synthetic book open in the worker's own code, run in this thread, and the template its creatures are read into. */

/** An invented template for the synthetic book's creatures. */
export const creatureTemplate: StatblockTemplate = {
  format: TEMPLATE_FORMAT,
  version: TEMPLATE_VERSION,
  id: 'test-creature-z9y8x7',
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'armor', label: 'Armor', type: 'number', meaning: 'armor' },
    { key: 'hp', label: 'Hit Points', type: 'number', meaning: 'hit-points' },
    { key: 'speed', label: 'Speed', type: 'number' },
    { key: 'features', label: 'Features', type: 'entries' },
  ],
  layout: { maxColumns: 1, blocks: [{ id: 'title000', type: 'title', field: 'name', level: 1 }, { id: 'armor000', type: 'stat', field: 'armor', look: 'run-in' }] },
};

export const TEMPLATES = [{ json: creatureTemplate }];

export async function openBook(): Promise<{ host: WorkerHost; pageCount: number; names: readonly ExpectedStatblock[] }> {
  const { bytes, expected } = await makeBook();
  const host = new WorkerHost({ loadRuntime: loadMupdf, sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')) });
  const opened = (await host.handle({ method: 'open', file: new Blob([bytes]) })).result as OpenResult;
  if (opened.kind !== 'opened') throw new Error('The synthetic book did not open.');
  return { host, pageCount: opened.info.pageCount, names: expected.statblocks };
}

