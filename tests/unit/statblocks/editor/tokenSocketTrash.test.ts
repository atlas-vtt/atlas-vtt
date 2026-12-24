import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import * as sass from 'sass';

/** The trash on a plugin's socket shows only under the pointer: jsdom has no hover, so its stylesheet is read. */

const SOCKET = fileURLToPath(new URL('../../../../src/app/statblocks/editor/token-socket/token-socket.scss', import.meta.url));
const TRASH = '.atlas-sb-token-socket__trash';

/** The opacity each rule gives the trash, as `selector @ media: value`. */
function trashOpacity(css: string): string[] {
  const found: string[] = [];
  postcss.parse(css).walkDecls('opacity', (declaration) => {
    const rule = declaration.parent;
    if (rule?.type !== 'rule') return;
    const media = rule.parent?.type === 'atrule' ? ` @ ${(rule.parent as postcss.AtRule).params}` : '';
    for (const selector of (rule as postcss.Rule).selectors) {
      if (selector.endsWith(TRASH)) found.push(`${selector}${media}: ${declaration.value}`);
    }
  });
  return found;
}

describe('the trash on a plugin\'s token socket', { timeout: 30_000 }, () => {
  it('is hidden at rest and shown while the socket is hovered or holds focus, and always where no pointer hovers', () => {
    const css = sass.compile(SOCKET, { logger: sass.Logger.silent }).css;
    expect(trashOpacity(css)).toEqual([
      `.atlas-vtt-plugin button${TRASH}: 0`,
      `.atlas-vtt-plugin .atlas-sb-token-socket-host:is(:hover, :focus-within) ${TRASH}: 1`,
      `.atlas-vtt-plugin .atlas-sb-token-socket-host ${TRASH} @ (hover: none): 1`,
      `body[data-atlas-pointer=coarse] .atlas-vtt-plugin .atlas-sb-token-socket-host ${TRASH}: 1`,
    ]);
  });
});
