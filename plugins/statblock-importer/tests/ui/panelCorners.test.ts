import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

/**
 * Atlas's corner system in the importer's own stylesheet: a panel's corner is a control's radius plus the inset its
 * window buttons stand at plus the border, so every one of those buttons has the control's radius on all its corners.
 */
describe('a book panel\'s window buttons', () => {
  it('stand a surface\'s inset from the panel\'s corner and from each other', () => {
    const row = declarations('.asi-importer.asi-panel-layer .asi-panel__buttons');
    expect(row).toEqual(expect.arrayContaining(['top: 4px', 'right: 4px', 'gap: 4px']));
  });

  it('are rounded alike on every corner, the close button too, concentric with the panel\'s corner', () => {
    const button = declarations('.asi-importer.asi-panel-layer .asi-panel__button.btn');
    expect(button.filter((each) => each.includes('radius'))).toEqual(['border-radius: 10px', 'border-top-right-radius: max(10px, calc(var(--atlas-panel-inner-radius, 15.5px) - 4px))']);
    const panel = declarations('.asi-importer.asi-panel-layer .asi-panel[data-mode=floating]');
    expect(panel).toEqual(expect.arrayContaining(['--atlas-panel-inner-radius: calc(15.5px - 1.5px)', 'border-radius: 15.5px']));
  });
});
describe('a dialog of the importer', () => {
  it('sets its title and its buttons apart by their padding alone, as Atlas\'s dialogs do: no line under the title or over the buttons, and no button with a corner of its own', () => {
    const head = declarations('.asi-importer .asi-dialog__head');
    const foot = declarations('.asi-importer .asi-dialog__foot');
    expect([head.length > 0, foot.length > 0]).toEqual([true, true]);
    expect([...head, ...foot].filter((each) => each.startsWith('border'))).toEqual([]);
    expect(declarations('.asi-importer .asi-dialog__foot > .btn:last-child')).toEqual([]);
  });
});
