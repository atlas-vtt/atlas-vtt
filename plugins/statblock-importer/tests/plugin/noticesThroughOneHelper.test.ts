import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every message of the importer goes through its notice helper (`src/ui/notice/notices.ts`), which shows it in the GM's
 * window in Atlas's look: Obsidian's own `Notice` shows it in the window Obsidian counts active, the players' too.
 */

const ROOT = path.resolve(__dirname, '../..');
const HELPER = path.join('src', 'ui', 'notice', 'notices.ts');

function sources(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(path.join(ROOT, file)).isDirectory()) return sources(file);
    return /\.tsx?$/.test(name) ? [file] : [];
  });
}

describe('the importer\'s messages', () => {
  it('are made by the notice helper alone', () => {
    const making = [...sources('src'), 'main.ts'].filter((file) => file !== HELPER && /new Notice\(/.test(readFileSync(path.join(ROOT, file), 'utf8')));
    expect(making).toEqual([]);
  });
});
