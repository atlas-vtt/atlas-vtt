import type { Plugin } from 'vite';

// Source text spliced into React DOM. Kept as a literal so no runtime value is ever turned into code.
const throwScriptError = 'throw new Error("Atlas does not support script elements")';

/**
 * The importer renders local UI and never loads executable scripts through React: this takes
 * script-element creation out of the bundled React DOM runtime, before bundling.
 */
export function reactDomScripts(): Plugin {
  return {
    name: 'asi-react-dom-scripts',
    enforce: 'pre',
    transform(code, id) {
      if (id.startsWith('\0')) return;
      const file = id.replaceAll('\\', '/').split('?')[0];
      if (!/\/react-dom\/cjs\/react-dom-client\.(production|development)\.js$/.test(file ?? '')) return;

      const createScript = /\b\w+\.createElement\("script"\)/g;
      const inertScript = /case "script":\s+\w+ = \w+\.createElement\("div"\);\s+\w+\.innerHTML = "<script>\\x3c\/script>";\s+\w+ = \w+\.removeChild\(\w+\.firstChild\);\s+break;/g;
      if ([...code.matchAll(createScript)].length !== 3 || [...code.matchAll(inertScript)].length !== 1) {
        throw new Error('React DOM script handling changed; review vite/reactDomScripts.mts');
      }
      const reject = `(() => { ${throwScriptError}; })()`;
      return {
        code: code.replace(createScript, reject).replace(inertScript, `case "script": ${throwScriptError};`),
        map: null,
      };
    },
  };
}
