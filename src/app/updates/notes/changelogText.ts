import type { ReleaseNote } from '../../changelog/types';

/** Newest first, so a cut keeps the releases a waiting update needs. */
const MAX_TEXT = 1024 * 1024;
const MAX_NOTE = 20_000;
const MAX_RELEASES = 200;
// `## 0.24.0 — Title` (Atlas), `## 0.1.4` (Books, Yassify), `## [1.2.0] - 2026-01-02` (Keep a Changelog).
const RELEASE = /^##[ \t]+\[?v?(\d+\.\d+\.\d+)\]?(?:[ \t]+[—–-][ \t]+(\S.*))?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function release(version: string, rest: string | undefined, body: string[]): ReleaseNote {
  const start = body.findIndex((line) => line.trim() !== '');
  const lines = start < 0 ? [] : body.slice(start);
  let date = rest !== undefined && DATE.test(rest.trim()) ? rest.trim() : undefined;
  if (date === undefined && lines.length > 0 && DATE.test(lines[0]!.trim())) date = lines.shift()!.trim();
  const title = rest !== undefined && rest.trim() !== '' && rest.trim() !== date ? rest.trim() : undefined;
  return {
    version,
    markdown: lines.join('\n').trim().slice(0, MAX_NOTE),
    ...(date !== undefined ? { date } : {}),
    ...(title !== undefined ? { title } : {}),
  };
}

/** The releases a `CHANGELOG.md` lists under `##` headings, in its order; text that is none is no release. */
export function parseChangelog(text: string): ReleaseNote[] {
  const notes: ReleaseNote[] = [];
  let open: { version: string; rest: string | undefined; body: string[] } | null = null;
  for (const written of text.slice(0, MAX_TEXT).split(/\r?\n/)) {
    const line = written.trimEnd();
    const heading = RELEASE.exec(line);
    if (heading || /^#{1,2}[ \t]/.test(line)) {
      if (open) notes.push(release(open.version, open.rest, open.body));
      if (notes.length >= MAX_RELEASES) return notes;
      open = heading ? { version: heading[1]!, rest: heading[2], body: [] } : null;
      continue;
    }
    open?.body.push(line);
  }
  if (open) notes.push(release(open.version, open.rest, open.body));
  return notes;
}
