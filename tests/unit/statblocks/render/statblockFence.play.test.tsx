// @vitest-environment jsdom
import { act, fireEvent, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarkdownPostProcessorContext } from 'obsidian';
import { TemplateLibrary } from '../../../../src/app/statblocks/library/TemplateLibrary';
import { NoteFieldWriter, type WriteOutcome } from '../../../../src/app/statblocks/notes/NoteFieldWriter';
import { NoteSource } from '../../../../src/app/statblocks/notes/noteSource';
import { StatblockFenceChild, registerStatblockFence, type FenceRolls } from '../../../../src/app/statblocks/render/statblockFence';
import type { OffMapRolls } from '../../../../src/app/services/statblockRolls';
import type { DiceRollResult } from '../../../../src/app/types/diceTypes';
import { addNote, creatureVault, type CreatureVault } from '../../../mocks/creatureVault';
import { MARSH_PATH, marshText } from '../library/templateTexts';
import { NATIVE, WARDEN } from './linkedStatblockKit';

vi.mock('../../../../src/app/atlasViewType', () => ({ ATLAS_VIEW_TYPE: 'atlas-vtt' }));

type Processor = (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => void;

const SLOTS = [{ name: '1st level', max: 3, used: 0 }];

/** The Marsh creature's id with a name, an attack that rolls and a Counters block of spell slots. */
const PLAYED_TEMPLATE = marshText({
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'attack', label: 'Attack', type: 'text' },
    { key: 'slots', label: 'Spell slots', type: 'counters' },
  ],
  layout: {
    maxColumns: 1,
    blocks: [
      { id: 'title001', type: 'title', field: 'name', level: 1 },
      { id: 'attack01', type: 'line', fields: ['attack'] },
      { id: 'slots001', type: 'counters', field: 'slots' },
    ],
  },
});

const WRITTEN: WriteOutcome = { applied: [], conflicts: [], backend: 'vault', problem: null };

let current: CreatureVault;
let write: ReturnType<typeof vi.spyOn<NoteFieldWriter, 'write'>>;
const children: StatblockFenceChild[] = [];

beforeEach(() => {
  current = creatureVault();
  current.files.set(MARSH_PATH, PLAYED_TEMPLATE);
  addNote(current, WARDEN, { ...NATIVE, attack: 'Bite 2d6+1', slots: SLOTS }, '```atlas-statblock\n```\n');
  Object.assign(current.app.workspace, { getLeavesOfType: () => [] });
  write = vi.spyOn(NoteFieldWriter.prototype, 'write').mockResolvedValue(WRITTEN);
});

afterEach(async () => {
  for (const child of children.splice(0)) child.onunload();
  await act(async () => { await Promise.resolve(); });
  vi.restoreAllMocks();
  TemplateLibrary.release(current.app);
  NoteSource.release(current.app);
  NoteFieldWriter.release(current.app);
  document.body.empty();
});

/** Draws the fence of the note at `path` embedded in another note, with no map open, rolling by `rolls`. */
async function embeddedFence(rolls: FenceRolls): Promise<HTMLElement> {
  const registerMarkdownCodeBlockProcessor = vi.fn();
  registerStatblockFence({ app: current.app, registerMarkdownCodeBlockProcessor }, { rolls });
  const processor = registerMarkdownCodeBlockProcessor.mock.calls[0]![1] as Processor;
  const el = document.body.createDiv('internal-embed').createDiv();
  processor('', el, { sourcePath: WARDEN, addChild: (child: StatblockFenceChild) => children.push(child) } as unknown as MarkdownPostProcessorContext);
  act(() => children.at(-1)!.onload());
  await vi.waitFor(() => expect(el.querySelector('.atlas-sb-sheet')?.textContent).toContain('1st level'));
  return el;
}

describe('an atlas-statblock fence embedded in another note, with no map open', () => {
  it('rolls its dice where the note shows its rolls, in the window it is drawn in', async () => {
    const rolled: Array<[string, Document]> = [];
    const rolls: FenceRolls = (doc): OffMapRolls => ({
      roll: (formula, source) => ({ formula, source } as DiceRollResult),
      show: (result) => rolled.push([result.formula, doc]),
    });
    const el = await embeddedFence(rolls);
    const die = await vi.waitFor(() => {
      const link = el.querySelector<HTMLElement>('.atlas-dice-link[data-formula="2d6+1"]');
      if (!link) throw new Error('The attack shows no die yet');
      return link;
    });
    act(() => die.click());
    expect(rolled).toEqual([['2d6+1', document]]);
  });

  it('presses a Counters pip into the statblock\'s note', async () => {
    const el = await embeddedFence(() => ({ roll: () => null, show: () => undefined }));
    const pips = within(el).getByRole('group', { name: '1st level' });
    await act(async () => { fireEvent.click(within(pips).getByRole('button', { name: '1st level 3 of 3' })); });
    expect(write).toHaveBeenCalledWith(WARDEN, [{ op: 'set', path: ['slots'], base: SLOTS, next: [{ ...SLOTS[0], used: 1 }] }]);
  });
});
