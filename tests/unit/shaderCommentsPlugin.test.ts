import { describe, expect, it } from 'vitest';
import { withoutShaderComments } from '../../vite/shader-comments.mts';

/** The text a template of `code` makes, with 7 for its one expression. */
const run = (code: string): string => (new Function('x', `return ${code}`) as (x: number) => string)(7);

describe('the comments of shaders in the built plugin', () => {
  it('are left out with the indentation, and every line break stays', () => {
    const code = '`#version 300 es\n/** Where it is. */\nin vec2 a; // its place\n  float b = 1.0 / 2.0;\n#define N ${x}\n/* one\n two */ void main() {}`';
    const made = withoutShaderComments(code);
    expect(run(made)).toBe('#version 300 es\n \nin vec2 a; \nfloat b = 1.0 / 2.0;\n#define N 7\n  void main() {}');
  });

  it('stay where one runs around an expression or past the end, with all of that shader', () => {
    for (const code of ['`vec2 a; /** good */ /* up to ${x} radii */ vec2 b;`', '`vec2 a; /* one */ // last`']) expect(withoutShaderComments(code)).toBe(code);
  });

  it('leaves every other template, string and comment as it is', () => {
    const code = 'const a = `see https://a.b/c // ${1}`, b = "vec2 /* no */", c = `\n  * {} /* css */`; /*! licence */';
    expect(withoutShaderComments(code)).toBe(code);
  });
});
