import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'sass';

const plugin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const compiled = new Map<string, string>();

/** A stylesheet of the plugin, compiled once: the importer's, or one a component imports itself (`src/ui/kit/select.scss`). */
function stylesheet(file = 'styles/importer.scss'): string {
  const css = compiled.get(file) ?? compile(path.join(plugin, file), { quietDeps: true, silenceDeprecations: ['import', 'slash-div', 'global-builtin'], logger: { warn: () => undefined } }).css;
  compiled.set(file, css);
  return css;
}

function declarationsIn(css: string, selector: string): string[] {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  return rules.filter((rule) => rule[1]?.split(',').some((each) => each.trim() === selector)).flatMap((rule) => (rule[2] ?? '').split(';').map((each) => each.trim()).filter(Boolean));
}

/** The declarations of every rule of the importer's stylesheet (or of `file`) whose selector is `selector`, at-rules' rules included. */
export function declarations(selector: string, file?: string): string[] {
  return declarationsIn(stylesheet(file), selector);
}

/** The declarations of the rules whose selector is `selector` inside every at-rule written `atRule` (`@container asi-view (max-width: 900px)`). */
export function declarationsWithin(atRule: string, selector: string, file?: string): string[] {
  const css = stylesheet(file);
  const found: string[] = [];
  for (let at = css.indexOf(`${atRule} {`); at >= 0; at = css.indexOf(`${atRule} {`, at + 1)) {
    const open = css.indexOf('{', at);
    let depth = 0;
    let end = open;
    for (; end < css.length; end++) {
      if (css[end] === '{') depth++;
      else if (css[end] === '}' && --depth === 0) break;
    }
    found.push(...declarationsIn(css.slice(open + 1, end), selector));
  }
  return found;
}
