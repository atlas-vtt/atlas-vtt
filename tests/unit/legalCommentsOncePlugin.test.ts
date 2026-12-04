import { describe, expect, it } from 'vitest';
import { legalCommentsOnce, withLegalCommentsOnce } from '../../vite/legal-comments-once.mts';

const LUCIDE = '/**\n* @license lucide-react v1.79.0 - ISC\n*\n* This source code is licensed under the ISC license.\n*/';

/** What `code` returns when run, so a test sees the program's meaning, not only its text. */
function run(code: string): unknown {
  return new Function(code)() as unknown;
}

describe('withLegalCommentsOnce', () => {
  it('keeps the first copy of a repeated notice and drops the rest with their line', () => {
    const code = `var a=1\n${LUCIDE}\n;var b=2\n${LUCIDE}\n;var c=3\n${LUCIDE}\n;return a+b+c`;
    const once = withLegalCommentsOnce(code);
    expect(once).toBe(`var a=1\n${LUCIDE}\n;var b=2\n;var c=3\n;return a+b+c`);
    expect(run(once)).toBe(6);
  });

  it('keeps notices that differ, and comments that are no notice', () => {
    const code = '/*! one */\nvar a=1;/*! two */\n/* plain */var b=2;/* plain */return a+b';
    expect(withLegalCommentsOnce(code)).toBe(code);
  });

  it('leaves a line break where a dropped notice ended a statement without a semicolon', () => {
    const notice = '/** @license x\n*/';
    const code = `${notice}\nfunction f(){return${notice}1}return f()`;
    const once = withLegalCommentsOnce(code);
    expect(once).toBe(`${notice}\nfunction f(){return\n1}return f()`);
    expect(run(code)).toBeUndefined();
    expect(run(once)).toBeUndefined();
  });

  it('keeps the tokens on either side of a dropped one-line notice apart', () => {
    const code = '/*! k */var a=1;return typeof/*! k */a';
    expect(run(withLegalCommentsOnce(code))).toBe('number');
  });

  it('never takes a notice out of a string', () => {
    const code = `var s=${JSON.stringify(LUCIDE)};\n${LUCIDE}\n;return s`;
    expect(run(withLegalCommentsOnce(code))).toBe(LUCIDE);
  });
});

describe('legalCommentsOnce', () => {
  type Output = { type: 'chunk'; code: string; map: object | null } | { type: 'asset'; source: string };
  const generate = (bundle: Record<string, Output>): void => {
    (legalCommentsOnce().generateBundle as (options: unknown, bundle: Record<string, Output>) => void)({}, bundle);
  };

  it('rewrites chunks without a source map and leaves mapped chunks and assets alone', () => {
    const code = `${LUCIDE}\n;${LUCIDE}\n;`;
    const bundle: Record<string, Output> = {
      'main.js': { type: 'chunk', code, map: null },
      'mapped.js': { type: 'chunk', code, map: {} },
      'styles.css': { type: 'asset', source: code },
    };
    generate(bundle);
    expect(bundle['main.js']).toEqual({ type: 'chunk', code: `${LUCIDE}\n;\n;`, map: null });
    expect(bundle['mapped.js']).toEqual({ type: 'chunk', code, map: {} });
    expect(bundle['styles.css']).toEqual({ type: 'asset', source: code });
  });
});
