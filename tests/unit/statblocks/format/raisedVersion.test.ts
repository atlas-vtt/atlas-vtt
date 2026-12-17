import { describe, expect, it } from 'vitest';
import { parseTemplate } from '../../../../src/app/statblocks/format/parseTemplate';
import { serializeTemplate } from '../../../../src/app/statblocks/format/templateFormat';
import { outgoingTemplate } from '../../../../src/app/statblocks/bundles/bundleTemplates';
import { readTemplateFile } from '../../../../src/app/statblocks/library/templateFiles';
import { BUILT_IN_TEMPLATES } from '../../../../src/app/statblocks/presets';
import { resolveNative } from '../../../../src/app/statblocks/resolve/resolveStatblock';
import { TEMPLATE_VERSION } from '../../../../src/app/statblocks/model/templateTypes';
import { BUTTONS } from '../../../fixtures/recoveryFixtures';
import { RAISED_CHARACTER_ID, REFILLS, SPELL_SLOTS, raisedCharacterJson, raisedCharacterText } from '../../../fixtures/raisedCharacterTemplate';

const PATH = 'atlas-vtt/statblock-templates/5E Character.atlastemplate';
const CHARACTER = raisedCharacterJson();

/** The file a save writes for the template read from `file`. */
const saved = (file: unknown): Record<string, unknown> => JSON.parse(serializeTemplate(parseTemplate(file).template!)) as Record<string, unknown>;

describe('a template whose "version" is higher than this Atlas\' format', () => {
  it('reads the 5E Character with an older Atlas\' leftovers, numbered 2, as an editable template of this Atlas\' format', () => {
    const file = readTemplateFile(PATH, raisedCharacterText());
    expect(file).toMatchObject({ status: 'ok', entry: { template: { id: RAISED_CHARACTER_ID, version: TEMPLATE_VERSION } } });
    const resolved = resolveNative('PCs/Hero.md', { kind: 'atlas', templateId: RAISED_CHARACTER_ID }, { name: 'Hero' }, { get: () => file.entry });
    expect(resolved.templateStatus).toBe('ok');
  });

  it('saves it as this Atlas\' format with the leftovers as the file had them', () => {
    expect(saved(CHARACTER)).toEqual({ ...CHARACTER, version: TEMPLATE_VERSION });
    expect(saved(CHARACTER)).toMatchObject({ refills: REFILLS, fields: expect.arrayContaining([SPELL_SLOTS]) });
  });

  it('exports and shares it as this Atlas\' format with the leftovers', async () => {
    const packed = await outgoingTemplate(PATH, raisedCharacterText(), null);
    expect(JSON.parse(packed!.text)).toEqual({ ...CHARACTER, version: TEMPLATE_VERSION });
  });

  it('reads every built-in numbered 7 as editable', () => {
    for (const builtIn of BUILT_IN_TEMPLATES) {
      const file = { ...JSON.parse(serializeTemplate(builtIn.template)) as object, id: 'shared-q7m2ka', version: 7 };
      expect(parseTemplate(file), builtIn.name).toMatchObject({ status: 'ok', template: { version: TEMPLATE_VERSION } });
    }
  });

  const fields = CHARACTER.fields as Record<string, unknown>[];
  const layout = CHARACTER.layout as { blocks: Record<string, unknown>[] };
  const unread: [string, Record<string, unknown>][] = [
    ['a key it does not know', { ...CHARACTER, initiative: 'dex' }],
    ['a field type it does not know', { ...CHARACTER, fields: [{ ...fields[0], type: 'clock' }, ...fields.slice(1)] }],
    ['a block type it does not know', { ...CHARACTER, layout: { ...layout, blocks: [...layout.blocks, { id: 'clock001', type: 'clock' }] } }],
    ['a value it cannot read', { ...CHARACTER, layout: { ...layout, blocks: layout.blocks.map((block) => (block.type === 'scores' ? { ...block, orientation: 'columns' } : block)) } }],
    ['a player setting it does not know', { ...CHARACTER, players: { ac: 'edit-own' } }],
    ['a recovery button with a key it does not know', { ...CHARACTER, recovery: [{ ...BUTTONS[0], confirm: false }, ...BUTTONS.slice(1)] }],
  ];

  it.each(unread)('reads one holding %s as editable, and saves that part as the file had it', (_what, file) => {
    expect(file).not.toEqual(CHARACTER);
    expect(parseTemplate(file).status).toBe('ok');
    expect(saved(file)).toEqual({ ...file, version: TEMPLATE_VERSION });
  });
});
