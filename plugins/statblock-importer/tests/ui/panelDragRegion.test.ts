import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('a band of the view that drags a frameless window', () => {
  it('takes no press from a book panel, the stash of minimised books lying in it, or a notice of the importer', () => {
    expect(declarations('.asi-importer.asi-panel-layer .asi-panel')).toContain('-webkit-app-region: no-drag');
    expect(declarations('.asi-importer.asi-panel-layer .asi-stash')).toContain('-webkit-app-region: no-drag');
    expect(declarations('.asi-importer.asi-notice.notice')).toContain('-webkit-app-region: no-drag');
  });
});
