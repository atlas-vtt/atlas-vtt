import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

const SELECT = 'src/ui/kit/select.scss';

describe('the select\'s list', () => {
  it('marks the chosen option as Atlas\'s own select does, and heads a group of options in sentence case', () => {
    const check = declarations('.asi-importer .asi-select-check', SELECT);
    expect(check).toContain('color: var(--text-accent)');
    expect(declarations('.asi-importer .asi-select-group-label', SELECT).join(' ')).not.toMatch(/text-transform|accent/);
  });
});
