import { describe, expect, it } from 'vitest';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import { parseProfile } from '../../src/profiles/profileValidation';
import type { TextBookReading, TextStep } from '../../src/textReader/readTextBook';
import type { WorkerRequest } from '../../src/worker/protocol';
import type { WorkerHost } from '../../src/worker/workerHost';
import { creatureTemplate, openBook, TEMPLATES } from './syntheticBook';

/** The synthetic book's layout as a saved profile: "speed" is read into no field. */
const SAVED: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'synthetic-layout-a1b2c3',
  name: 'Synthetic layout',
  recognise: {
    fonts: ['Helvetica-Bold~48', 'Helvetica-Oblique~46', 'Helvetica~46', 'Oxanium-ExtraLight-5223'],
    labels: ['armor', 'hit points', 'rank', 'speed', 'tier'],
    minScore: 0.75,
  },
  glyphs: [],
  variants: [
    {
      id: 'a',
      shape: 'block',
      start: 'Helvetica-Bold~48|12|1f1f1f',
      signature: ['armor', 'hit points', 'rank', 'speed', 'tier'],
      labels: [
        {
          label: 'speed',
          target: null,
        },
      ],
      slots: [],
      entries: [],
      rareLabels: [],
      descriptionLook: null,
      entryLook: 'Helvetica-Bold#2039583',
      rest: null,
      freeText: null,
      besideLabels: true,
      skipped: false,
    },
  ],
  fieldOrder: [
    {
      variant: 'a',
      labels: ['tier', 'rank', 'armor', 'hit points', 'speed'],
    },
  ],
  meaningHints: [
    {
      label: 'armor',
      meaning: 'armor',
    },
    {
      label: 'hit points',
      meaning: 'hit-points',
    },
  ],
  art: null,
};

async function readText(host: WorkerHost, request: Omit<Extract<WorkerRequest, { method: 'read-text' }>, 'method'>, steps: TextStep[] = []): Promise<TextBookReading> {
  const { result } = await host.handle({ method: 'read-text', ...request }, (step) => {
    steps.push(step);
    return Promise.resolve();
  });
  return result as TextBookReading;
}

describe('the reading by text in the worker', () => {
  it('reads the book in one request where a profile knows its layout, with the profile\'s rules, saying each step as it comes to it', async () => {
    expect(parseProfile(SAVED).problems).toEqual([]);
    const { host, pageCount, names } = await openBook();
    const steps: TextStep[] = [];
    const { read, skipped } = await readText(host, { profiles: [SAVED], templates: TEMPLATES, skip: [] }, steps);
    expect(skipped).toEqual([]);
    expect(read?.template).toBe(creatureTemplate.id);
    expect(read?.statblocks.map((statblock) => String(statblock.fields.name).toUpperCase())).toEqual(names.map((statblock) => statblock.name));
    expect(read?.statblocks[0]?.fields).toMatchObject({ armor: 12, hp: 18 });
    // The profile reads "speed" into no field, where the template's own Speed would take it.
    expect(read?.statblocks.filter((statblock) => statblock.fields.speed !== undefined)).toEqual([]);
    const own = await readText(host, { profiles: [{ ...SAVED, variants: SAVED.variants.map((variant) => ({ ...variant, labels: [] })) }], templates: TEMPLATES, skip: [] });
    expect(own.read?.statblocks.some((statblock) => statblock.fields.speed !== undefined)).toBe(true);
    const pages = Array.from({ length: pageCount }, (_, page) => page);
    expect(steps).toEqual([...pages.map((page) => ({ pass: 'summary', page })), { pass: 'book' }, ...pages.map((page) => ({ pass: 'analyse', page })), { pass: 'book' }]);
  });

  it('reads a book no profile knows by the rules alone, which read "speed" into the template\'s own Speed', async () => {
    const { host, names } = await openBook();
    const { read, skipped } = await readText(host, { profiles: [{ ...SAVED, recognise: { ...SAVED.recognise, fonts: ['Garamond-Regular'], labels: ['parry', 'morale'] } }], templates: TEMPLATES, skip: [] });
    expect(skipped).toEqual([]);
    expect(read?.statblocks.map((statblock) => String(statblock.fields.name).toUpperCase())).toEqual(names.map((statblock) => statblock.name));
    expect(read?.statblocks.some((statblock) => statblock.fields.speed !== undefined)).toBe(true);
  });

  it('passes over the pages it is asked to skip, and lists them', async () => {
    const { host, names } = await openBook();
    const { read, skipped } = await readText(host, { profiles: [SAVED], templates: TEMPLATES, skip: [1] });
    expect(skipped).toEqual([1]);
    expect(read?.statblocks.map((statblock) => String(statblock.fields.name).toUpperCase())).toEqual(names.filter((statblock) => statblock.page !== 1).map((statblock) => statblock.name));
  });
});
