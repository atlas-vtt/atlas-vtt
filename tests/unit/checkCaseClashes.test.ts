import { describe, expect, it } from 'vitest';
import { caseClashes } from '../../scripts/check-case-clashes.mjs';

describe('the case clash check', () => {
  it('finds files, folders and importable modules whose names differ only in case', () => {
    expect(caseClashes([
      'styles/Panel.scss', 'styles/panel.scss',
      'src/dice/PresetFace.tsx', 'src/dice/presetFace.ts',
      'src/Looks/a.ts', 'src/looks/b.ts',
      'src/dice/Roll/index.ts', 'src/dice/roll.ts',
    ])).toEqual([
      ['styles/Panel.scss', 'styles/panel.scss'],
      ['src/Looks', 'src/looks'],
      ['src/dice/Roll', 'src/dice/roll'],
      ['src/dice/PresetFace', 'src/dice/presetFace'],
    ]);
  });

  it('lets a component keep its stylesheet and a module its test, which no import confuses', () => {
    expect(caseClashes(['src/dice/Select.tsx', 'src/dice/select.scss', 'src/dice/roll.ts', 'src/dice/roll.test.ts', 'src/dice/a.ts', 'src/dice/b.ts'])).toEqual([]);
  });
});
