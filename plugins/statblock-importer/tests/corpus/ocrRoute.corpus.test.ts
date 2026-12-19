import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { isScannedPage } from '../../src/source/mupdfScanCheck';
import { openMupdf } from '../../src/source/mupdfSource';
import { textSourceOf } from '../../src/textReader/ocr/textSource';
import { corpusDir } from './corpusBooks';

/**
 * Where each corpus book takes its lines from (`textSource`), beside how many of its pages are
 * scans one by one: the measurement the rule stands on. Books whose lines come from our recogniser
 * must be scans on every page, and no other book may be sent to it. The unknown suite's PDFs and the
 * text lab's are measured, and those of `ATLAS_ROUTE_EXTRA=<folder>`.
 */

const folders = [path.join(corpusDir(), 'text-lab/unknown/pdfs'), path.join(corpusDir(), 'text-lab/pdfs'), process.env.ATLAS_ROUTE_EXTRA ?? ''].filter((folder) => folder && existsSync(folder));
const pdfs = [...new Set(folders.flatMap((folder) => readdirSync(folder).filter((file) => file.endsWith('.pdf')).map((file) => realpathSync(path.join(folder, file)))))];

describe.skipIf(pdfs.length === 0)('where each corpus book takes its lines from', () => {
  it('recognises only books that are scans on every page', async () => {
    const { mupdf } = await loadMupdf();
    const rows: string[] = [];
    for (const pdf of pdfs) {
      const bytes = new Uint8Array(readFileSync(pdf));
      const opened = openMupdf(mupdf, { bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
      if (opened.kind !== 'opened') continue;
      const info = opened.source.info();
      opened.source.close();
      const document = mupdf.Document.openDocument(bytes, 'application/pdf');
      let scanned = 0;
      try {
        for (let index = 0; index < info.pageCount; index++) {
          const page = document.loadPage(index);
          try {
            if (isScannedPage(mupdf, page)) scanned++;
          } finally {
            page.destroy();
          }
        }
      } finally {
        document.destroy();
      }
      const source = textSourceOf(info);
      rows.push(`${info.sha256.slice(0, 8)} ${source.padEnd(5)} scanned pages ${scanned}/${info.pageCount}`);
      if (source === 'ocr') expect(scanned, `${info.sha256.slice(0, 8)} is recognised with pages that are no scans`).toBe(info.pageCount);
    }
    console.log(rows.join('\n'));
  }, 1_800_000);
});
