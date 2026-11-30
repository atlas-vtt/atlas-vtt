import { describe, expect, it } from 'vitest';
import { caseClashes } from '../../scripts/check-case-clashes.mjs';

describe('the case clash check', () => {
  it('finds files and folders a checkout cannot keep apart', () => {
    expect(caseClashes(['styles/Panel.scss', 'styles/panel.scss', 'src/Looks/a.ts', 'src/looks/b.ts', 'assets/Icons', 'assets/icons/a.svg', 'src/a/Foo.TS', 'src/a/foo.ts'])).toEqual([
      ['styles/Panel.scss', 'styles/panel.scss'],
      ['assets/Icons', 'assets/icons'],
      ['src/a/Foo.TS', 'src/a/foo.ts'],
      ['src/Looks', 'src/looks'],
      ['src/a/Foo', 'src/a/foo'],
    ]);
  });

  it('finds what an import without its ending resolves differently: modules, declarations and folders by their index', () => {
    expect(caseClashes(['src/dice/PresetFace.tsx', 'src/dice/presetFace.ts', 'src/dice/Roll/index.ts', 'src/dice/roll.ts', 'src/types/Shape.d.ts', 'src/types/shape.ts'])).toEqual([
      ['src/dice/PresetFace', 'src/dice/presetFace'],
      ['src/dice/Roll', 'src/dice/roll'],
      ['src/types/Shape', 'src/types/shape'],
    ]);
  });

  it('lets a component keep its stylesheet, a module its test, and a folder without an index a module of its name', () => {
    expect(caseClashes(['src/dice/Select.tsx', 'src/dice/select.scss', 'src/dice/roll.ts', 'src/dice/roll.test.ts', 'src/dice/Faces/d6.svg', 'src/dice/faces.ts'])).toEqual([]);
  });
});
