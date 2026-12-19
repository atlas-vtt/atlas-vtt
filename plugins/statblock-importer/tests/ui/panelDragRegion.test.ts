import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('a band of the view that drags a frameless window', () => {
  it('takes no press from a book panel or the stash of minimised books lying in it', () => {
    expect(declarations('.asi-importer.asi-panel-layer .asi-panel')).toContain('-webkit-app-region: no-drag');
    expect(declarations('.asi-importer.asi-panel-layer .asi-stash')).toContain('-webkit-app-region: no-drag');
  });
});
