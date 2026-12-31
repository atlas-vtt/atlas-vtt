import type { Plugin } from 'vite';
import { parseSync, Visitor } from 'vite';

/** Words only shader code has: a template that holds none of them is left as it is. */
const SHADER = /\b(?:vec[234]|sampler2D|gl_Position)\b/;
/** A comment as shader code writes it, and the space that starts a line. A line comment leaves its line break. */
const WASTE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*(?=\n)|(?<=\n)[ \t]+/g;

/** The lines a comment leaves empty. */
const EMPTY_LINES = /\n(?:[ \t]*\n)+/g;

/** The space beside a mark that needs none. Not beside `+`, `-`, `/`, `<` and `>`, which mean something else where they meet another: `array<f32> = a`. */
const SPACES = /(?<![<>][ \t]*)[ \t]*([=,;(){}?:*])[ \t]*/g;

/** `text` without the spaces no compiler needs. Its first line may go on from an expression, and one that starts with `#` tells its parts by their spaces. */
const tightened = (text: string): string => text.split('\n').map((line, i) => (i === 0 || line.startsWith('#') ? line : line.replace(SPACES, '$1'))).join('\n');

/** `text` without its comments and empty lines, null where one goes on past its end or an expression, so that nothing can be told of it. */
function withoutComments(text: string): string | null {
  const kept = text.replace(WASTE, (found) => (found.startsWith('/*') ? ' ' : ''));
  return kept.includes('/*') || kept.includes('*/') || kept.includes('//') ? null : tightened(kept.replace(EMPTY_LINES, '\n'));
}

/**
 * `code` with the comments, the empty lines and the spaces left out of the shaders in its templates: a minifier takes them for
 * text, and they were 45 kB of the plugin. A template with a comment around an expression stays as it is.
 */
export function withoutShaderComments(code: string): string {
  const edits: { start: number; end: number; text: string }[] = [];
  new Visitor({
    TemplateLiteral({ quasis }) {
      if (!quasis.some(({ value }) => SHADER.test(value.raw))) return;
      const made = quasis.map(({ start, end, value }) => ({ start, end, raw: value.raw, text: withoutComments(value.raw) }));
      if (made.some(({ text }) => text === null)) return;
      for (const { start, end, raw, text } of made) {
        // Where a parser counts the marks around a part as its own, only the text itself is replaced.
        const at = code.indexOf(raw, start);
        if (text !== null && text !== raw && at >= start && at + raw.length <= end + 2) edits.push({ start: at, end: at + raw.length, text });
      }
    },
  }).visit(parseSync('bundle.js', code).program);
  edits.sort((a, b) => a.start - b.start);
  let kept = '';
  let at = 0;
  for (const { start, end, text } of edits) {
    if (start < at) continue;
    kept += code.slice(at, start) + text;
    at = end;
  }
  return kept + code.slice(at);
}

/** Leaves the comments of shaders out of each chunk. A chunk with a source map keeps them, as the map points past them. */
export function shaderComments(): Plugin {
  return {
    name: 'atlas-shader-comments',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk' && !output.map) output.code = withoutShaderComments(output.code);
      }
    },
  };
}
