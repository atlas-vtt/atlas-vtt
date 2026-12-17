import { describe, expect, it } from 'vitest';
import { deleteSelection, duplicateSelection, pasteClip } from '../../../../src/app/statblocks/editor/template-editor/blockActions';
import { copyBlocks } from '../../../../src/app/statblocks/editor/template-editor/blockClipboard';
import { commitLabel } from '../../../../src/app/statblocks/editor/template-editor/labelCommit';
import { parseTemplate } from '../../../../src/app/statblocks/format/parseTemplate';
import { serializeTemplate } from '../../../../src/app/statblocks/format/templateFormat';
import { fieldByKey } from '../../../../src/app/statblocks/model/fieldKeys';
import { withHeader } from '../../../../src/app/statblocks/model/headerDuplicates';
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

describe('a copy never takes a key notes may hold values under', () => {
  const pasted = (target: FakeSession, source: StatblockTemplate, id: string, after: string): TemplateBlock | undefined => {
    const clip = copyBlocks(source, [id]);
    if (!clip) throw new Error('nothing copied');
    return blockOf(target, pasteClip(target, clip, after).inserted);
  };
  const problemsOf = (t: StatblockTemplate): string[] => parseTemplate(JSON.parse(serializeTemplate(t))).problems;

  it('pastes a key the template renamed into a field of its own, so the renamed field and its tile stay as they were', () => {
    const target = new FakeSession(template(
      [{ id: 'statmv01', type: 'stat', field: 'movement', look: 'run-in' }],
      [{ key: 'movement', label: 'Movement', type: 'text', formerKeys: ['speed'] }],
    ));
    const copy = pasted(target, sampleTemplate(), 'stat-sp1', 'statmv01');
    expect(copy).toMatchObject({ field: 'speed_2' });
    expect(fieldByKey(target.template.fields, 'speed_2')).toEqual({ key: 'speed_2', label: 'Speed', type: 'text' });
    target.apply((current) => commitLabel(current, copy?.id ?? '', 'Fly speed').template);
    expect(labelOf(target.template, 'movement')).toBe('Movement');
    expect(problemsOf(target.template)).toEqual([]);
  });

  it('pastes a key another field holds in other letters into a field of its own', () => {
    const target = new FakeSession(template(
      [{ id: 'statac09', type: 'stat', field: 'AC', look: 'run-in' }],
      [{ key: 'AC', label: 'Defence', type: 'number' }],
    ));
    expect(pasted(target, sampleTemplate(), 'stat-ac1', 'statac09')).toMatchObject({ field: 'ac_2' });
    expect(target.template.fields.map((field) => field.key)).toEqual(['AC', 'ac_2']);
    expect(problemsOf(target.template)).toEqual([]);
  });

  it('pastes a key the header shows into a field of its own, which stays on the card when the template is read again', () => {
    const target = new FakeSession(withHeader(template([{ id: 'divider9', type: 'divider' }])));
    const source = template([{ id: 'statdt01', type: 'stat', field: 'type', look: 'run-in' }], [{ key: 'type', label: 'Damage type', type: 'text' }]);
    const copy = pasted(target, source, 'statdt01', 'divider9');
    expect(copy).toMatchObject({ field: 'type_2' });
    target.apply((current) => commitLabel(current, copy?.id ?? '', 'Damage').template);
    expect(labelOf(target.template, 'type')).toBe('Type');
    const reread = parseTemplate(JSON.parse(serializeTemplate(target.template))).template;
    expect(reread && findBlock(withHeader(reread).layout.blocks, copy?.id ?? '')).not.toBeNull();
  });

  it('duplicates a numbered key under the next number, never the key without it', () => {
    const s = new FakeSession(template(
      [{ id: 'statar02', type: 'stat', field: 'armor_2', look: 'run-in' }, { id: 'statsl01', type: 'stat', field: 'slot_1', look: 'run-in' }],
      [{ key: 'armor_2', label: 'Armor', type: 'number' }, { key: 'slot_1', label: '1st-level slots', type: 'number' }],
    ));
    const copies = duplicateSelection(s, ['statar02', 'statsl01']).select ?? [];
    expect(copies.map((id) => blockOf(s, id))).toMatchObject([{ field: 'armor_3' }, { field: 'slot_2' }]);
  });

  it('duplicates several tiles in the order they stand, their fields too', () => {
    const s = new FakeSession(template(
      [{ id: 'statac01', type: 'stat', field: 'ac', look: 'run-in' }, { id: 'statac02', type: 'stat', field: 'ac_2', look: 'run-in' }],
      [{ key: 'ac', label: 'Armor class', type: 'number' }, { key: 'ac_2', label: 'Touch', type: 'number' }],
    ));
    const copies = duplicateSelection(s, ['statac01', 'statac02']).select ?? [];
    expect(copies.map((id) => blockOf(s, id))).toMatchObject([{ field: 'ac_3' }, { field: 'ac_4' }]);
    expect(s.template.fields.map((field) => field.key)).toEqual(['ac', 'ac_2', 'ac_3', 'ac_4']);
  });
});
