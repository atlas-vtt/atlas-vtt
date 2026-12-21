import { describe, expect, it } from 'vitest';
import { BUILT_IN_TEMPLATES } from '../../src/atlasModel/statblocks/presets';
import { extractingTexts as deExtracting } from '../../src/i18n/locales/de/extracting';
import { en } from '../../src/i18n/locales/en';
import { extractingTexts } from '../../src/i18n/locales/en/extracting';
import { extractingTexts as zhExtracting } from '../../src/i18n/locales/zh/extracting';
import { SRD_MONSTER_NAMES } from '../../src/scan/fiveE/knownNames';
import { extractingLocaleModules, releaseLeftovers } from '../../vite/releaseLeftovers.mts';

/** Each thing the release must not hold, put into a bundle that holds nothing of extraction. */
const CLEAN = `const a=${JSON.stringify(en['tokens.command'])};function b(){return a}`;
/** Names this short are words of anything; the check looks for longer ones. */
const named = BUILT_IN_TEMPLATES.find(({ name }) => name.length >= 16)?.name ?? '';
const attribution = BUILT_IN_TEMPLATES.map(({ template }) => template.source?.attribution).find((text) => text !== undefined) ?? '';

describe('what the release must not hold', () => {
  it('finds nothing in a bundle of the release alone', () => {
    expect(releaseLeftovers(CLEAN)).toEqual([]);
  });

  it("finds the recogniser's loader", () => {
    expect(releaseLeftovers(`${CLEAN}W("missing function: _ZN9tesseract11TessBaseAPI10GetOsdTextEi")`)).toHaveLength(1);
  });

  it('finds a template by its name, and its licence text', () => {
    expect(releaseLeftovers(`${CLEAN}ze("x",${JSON.stringify(named)},1)`)).toHaveLength(1);
    expect(releaseLeftovers(`${CLEAN}const s={attribution:${JSON.stringify(attribution)}}`)).toHaveLength(1);
  });

  it("finds the SRD's names as a list, not one name alone", () => {
    const list = (count: number): string => JSON.stringify(SRD_MONSTER_NAMES.slice(0, count));
    expect(releaseLeftovers(`${CLEAN}const n=${list(6)}`)).toHaveLength(1);
    expect(releaseLeftovers(`${CLEAN}const n=${list(5)}`)).toEqual([]);
  });

  it('finds a text only extraction shows across every registered locale, and none the release shows too', () => {
    expect(releaseLeftovers(`${CLEAN}const e=${JSON.stringify(extractingTexts['entry.command'])}`)).toHaveLength(1);
    expect(releaseLeftovers(`${CLEAN}const d=${JSON.stringify(deExtracting['entry.command'])}`)).toHaveLength(1);
    expect(releaseLeftovers(`${CLEAN}const z=${JSON.stringify(zhExtracting['scan.zeroHint'])}`)).toHaveLength(1);
    expect(releaseLeftovers(`${CLEAN}const e=${JSON.stringify(en['library.findPdf'])}`)).toEqual([]);
  });

  it('flags rendered extracting locale modules while ignoring tree-shaken and release locale modules', () => {
    expect(extractingLocaleModules({
      '/repo/plugins/statblock-importer/src/i18n/locales/de/reader.ts': { renderedLength: 420 },
      '/repo/plugins/statblock-importer/src/i18n/locales/de/extracting/index.ts': { renderedLength: 0 },
      '/repo/plugins/statblock-importer/src/i18n/locales/fr/extracting/scan.ts': { renderedLength: 128 },
    })).toEqual(['/repo/plugins/statblock-importer/src/i18n/locales/fr/extracting/scan.ts']);
  });
});
