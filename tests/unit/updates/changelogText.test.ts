import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseChangelog } from '../../../src/app/updates/notes/changelogText';

describe('parseChangelog', () => {
  it('reads Atlas\'s own CHANGELOG.md: title, date line and its sections', () => {
    const notes = parseChangelog(readFileSync('CHANGELOG.md', 'utf8'));
    const books = notes.find((note) => note.version === '0.24.0');
    expect(books).toMatchObject({ version: '0.24.0', title: 'Atlas VTT - Books', date: '2026-12-21' });
    expect(books!.markdown.startsWith('### New\n\n- **Books in Atlas:**')).toBe(true);
    expect(notes.every((each) => /^\d+\.\d+\.\d+$/.test(each.version))).toBe(true);
  });

  it('reads the format of Books and Yassify, bullets under a bare version', () => {
    const notes = parseChangelog(readFileSync('plugins/statblock-importer/CHANGELOG.md', 'utf8'));
    const darkPages = notes.findIndex((note) => note.version === '0.1.4');
    expect(notes.slice(darkPages, darkPages + 2)).toEqual([
      expect.objectContaining({ version: '0.1.4', markdown: expect.stringMatching(/^- Dark pages:/) }),
      expect.objectContaining({ version: '0.1.3' }),
    ]);
    expect(notes[0]).not.toHaveProperty('title');
  });

  it('reads Keep a Changelog headings, and skips Unreleased and what is no release', () => {
    const text = '# Changelog\n\n## [Unreleased]\n- soon\n\n## [1.2.0] - 2026-01-02\n- one\n\n## v1.1.0 — Rain\n- two\n\n## nonsense\n- three';
    expect(parseChangelog(text)).toEqual([
      { version: '1.2.0', date: '2026-01-02', markdown: '- one' },
      { version: '1.1.0', title: 'Rain', markdown: '- two' },
    ]);
  });

  it('reads nothing from HTML or noise, and caps a huge file', () => {
    expect(parseChangelog('<!doctype html><html><body>404: Not Found</body></html>')).toEqual([]);
    const huge = Array.from({ length: 5000 }, (_, i) => `## 0.0.${5000 - i}\n- ${'x'.repeat(100_000)}`).join('\n');
    const notes = parseChangelog(huge);
    expect(notes.length).toBeLessThanOrEqual(200);
    expect(notes[0]!.markdown.length).toBe(20_000);
  });
});
