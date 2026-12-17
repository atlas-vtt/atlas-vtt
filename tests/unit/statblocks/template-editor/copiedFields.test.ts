import { describe, expect, it } from 'vitest';
import { deleteSelection, duplicateSelection, pasteClip } from '../../../../src/app/statblocks/editor/template-editor/blockActions';
import { copyBlocks } from '../../../../src/app/statblocks/editor/template-editor/blockClipboard';
import { commitLabel } from '../../../../src/app/statblocks/editor/template-editor/labelCommit';
import { fieldByKey } from '../../../../src/app/statblocks/model/fieldKeys';
import { findBlock } from '../../../../src/app/statblocks/model/treeQueries';
import type { StatblockTemplate, TemplateBlock } from '../../../../src/app/statblocks/model/templateTypes';
import { FakeSession, sampleTemplate, template } from './editorKit';

const blockOf = (s: FakeSession, id: string | undefined): TemplateBlock | undefined => findBlock(s.template.layout.blocks, id ?? '')?.block;
const labelOf = (t: StatblockTemplate, key: string): string | undefined => fieldByKey(t.fields, key)?.label;

/** Hit points tracked against a maximum, both in one Metric, hidden from players. */
function trackedTemplate(): StatblockTemplate {
  return {
    ...template(
      [{ id: 'metric01', type: 'metric', fields: ['hp', 'hp_max'], heading: 'Health' }],
      [
        { key: 'hp', label: 'Hit points', type: 'number', meaning: 'hit-points', tracks: { counts: 'down', max: 'hp_max' }, formerKeys: ['health'] },
        { key: 'hp_max', label: 'Hit points max', type: 'number' },
      ],
    ),
    players: { hp: 'hidden' },
  };
}

describe('a copied tile has a field of its own', () => {
  it('duplicates a value into a field of its own, so relabelling the copy leaves the original as it was', () => {
    const s = new FakeSession(sampleTemplate());
    const copyId = duplicateSelection(s, ['stat-hp1']).select?.[0];
    const copy = blockOf(s, copyId);
    expect(copy).toMatchObject({ type: 'stat', field: 'hp_2' });
    expect(blockOf(s, 'stat-hp1')).toMatchObject({ field: 'hp' });
    expect(fieldByKey(s.template.fields, 'hp_2')).toEqual({ key: 'hp_2', label: 'Hit points', type: 'number' });
    s.apply((current) => commitLabel(current, copyId ?? '', 'Temporary hit points').template);
    expect(labelOf(s.template, 'hp')).toBe('Hit points');
    expect(labelOf(s.template, 'hp_2')).toBe('Temporary hit points');
  });

  it('gives a duplicated Metric its own numbers, keeps what they track among the copies and the player setting, and neither meaning nor former key', () => {
    const s = new FakeSession(trackedTemplate());
    const copy = blockOf(s, duplicateSelection(s, ['metric01']).select?.[0]);
    expect(copy).toMatchObject({ type: 'metric', fields: ['hp_2', 'hp_max_2'] });
    expect(fieldByKey(s.template.fields, 'hp_2')).toEqual({ key: 'hp_2', label: 'Hit points', type: 'number', tracks: { counts: 'down', max: 'hp_max_2' } });
    expect(fieldByKey(s.template.fields, 'hp')?.tracks).toEqual({ counts: 'down', max: 'hp_max' });
    expect(s.template.players).toEqual({ hp: 'hidden', hp_2: 'hidden' });
    expect(s.steps).toBe(1);
    s.undo();
    expect(s.template).toEqual(trackedTemplate());
  });

  it('pastes a copy into the same template with a field of its own; after the original is gone, back onto its field', () => {
    const s = new FakeSession(sampleTemplate());
    const clip = copyBlocks(s.template, ['stat-ac1']);
    if (!clip) throw new Error('nothing copied');
    expect(blockOf(s, pasteClip(s, clip, 'divider1').inserted)).toMatchObject({ field: 'ac_2' });
    deleteSelection(s, ['stat-ac1']);
    deleteSelection(s, [s.template.layout.blocks.find((block) => 'field' in block && block.field === 'ac_2')?.id ?? '']);
    expect(blockOf(s, pasteClip(s, clip, 'divider1').inserted)).toMatchObject({ field: 'ac' });
  });

  it('pastes into another template that shows the same key with a field of its own, as the clip defines it', () => {
    const other = new FakeSession(template(
      [{ id: 'stat-sp9', type: 'stat', field: 'speed', look: 'run-in' }],
      [{ key: 'speed', label: 'Pace', type: 'number' }],
    ));
    const clip = copyBlocks(sampleTemplate(), ['stat-sp1']);
    if (!clip) throw new Error('nothing copied');
    expect(blockOf(other, pasteClip(other, clip, 'stat-sp9').inserted)).toMatchObject({ field: 'speed_2' });
    expect(other.template.fields).toEqual([{ key: 'speed', label: 'Pace', type: 'number' }, { key: 'speed_2', label: 'Speed', type: 'text' }]);
  });
});
