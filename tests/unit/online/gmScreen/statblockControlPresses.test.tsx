// @vitest-environment jsdom
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTROL_BURST } from '../../../../src/app/online/gmScreen/statblocks/statblockPresses.ts';
import type { DrawnElement, DrawnNode, GmScreenMessage } from '../../../../src/app/online/protocol/index.ts';
import { serializeTemplate } from '../../../../src/app/statblocks/format/templateFormat';
import { TemplateLibrary } from '../../../../src/app/statblocks/library/TemplateLibrary';
import { updateBlock } from '../../../../src/app/statblocks/model/treeOps';
import { FIVE_E_2014_MONSTER } from '../../../../src/app/statblocks/presets/fiveE2014';
import type { StatblockScenario } from '../../../fixtures/gmScreenStatblockNotes';
import { auto, native, showingHag } from './statblockRollsRig.ts';
import { heardBy, type StatblocksSession } from './statblocksSession.ts';
import { TestScene, tokensOf } from './statblocksRig.ts';
import type { Device } from './sessionRig.ts';

type PressAnswer = Extract<GmScreenMessage, { t: 'statblock-press-answer' }>;

let session: StatblocksSession | null = null;

afterEach(() => {
  cleanup();
  session?.screen.dispose();
  if (session) TemplateLibrary.release(session.harness.app);
  session?.harness.dispose();
  session = null;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** The hag casting spells, on a template of the vault that shows each level of spells as a tab, cantrips open. */
const spellcaster: StatblockScenario = {
  ...native,
  note: native.note
    .replace('atlas-template: builtin:5e-2014-monster', 'atlas-template: marsh-spellcaster-a1b2c3')
    .replace('actions:\n', 'spells:\n  - The hag casts spells.\n  - Cantrips (at will): mage hand\n  - 1st level (2 slots): charm person\nactions:\n'),
  templates: {
    'Templates/Spellcaster.atlastemplate': serializeTemplate({
      ...FIVE_E_2014_MONSTER.template,
      id: 'marsh-spellcaster-a1b2c3',
      layout: updateBlock(FIVE_E_2014_MONSTER.template.layout, 'e4spell0', 'spells', { look: 'tabs' }).layout,
    }),
  },
};

/** The texts an element and everything it holds show. */
const textIn = (node: DrawnNode): string => (typeof node === 'string' ? node : (node.k ?? []).map(textIn).join(''));

/** The tabs of a drawn statblock's tab strips, each with its number where Atlas numbered it. */
function tabsIn(nodes: readonly DrawnNode[]): { readonly text: string; readonly press: number | undefined }[] {
  return nodes.flatMap((node) => (typeof node === 'string' ? [] : [
    ...(node.c?.includes('atlas-sb-tab') ? [{ text: textIn(node), press: node.press }] : []),
    ...tabsIn(node.k ?? []),
  ]));
}

const hagScene = (): TestScene => new TestScene('view-1', { ...tokensOf(native), ...tokensOf(auto) });

/** The classes an element and everything it holds carry. */
const classesIn = (node: DrawnNode): string[] => (typeof node === 'string' ? [] : [...(node.c ?? []), ...(node.k ?? []).flatMap(classesIn)]);

/** The controls of a drawn statblock, in the order Atlas numbered them, each with the classes it and its icon carry. */
function controlsIn(nodes: readonly DrawnNode[]): { readonly press: number; readonly classes: string[] }[] {
  return nodes.flatMap((node) => (typeof node === 'string' ? [] : [
    ...(node.press === undefined ? [] : [{ press: node.press, classes: classesIn(node) }]),
    ...controlsIn(node.k ?? []),
  ]));
}

const control = (nodes: readonly DrawnNode[], icon: string): number => controlsIn(nodes).find((each) => each.classes.includes(icon))!.press;

const pressAnswers = (device: Device): PressAnswer[] => device.heard.filter((message): message is PressAnswer => message.t === 'statblock-press-answer');

async function pressAnswerTo(started: StatblocksSession, device: Device, id: number): Promise<string | null> {
  return (await heardBy(started.rig, device, 'statblock-press-answer', (answer) => answer.id === id)).refused;
}

describe('what a device\'s press on a statblock\'s token controls does', { timeout: 30_000 }, () => {
  it('numbers the token controls Atlas draws, and only those', async () => {
    const { started, drawn } = await showingHag(hagScene());
    session = started;
    const controls = controlsIn(drawn.nodes);
    expect(controls.map((each) => each.press)).toEqual(controls.map((_, at) => at));
    expect(controls.some((each) => each.classes.includes('lucide-minus'))).toBe(true);
    expect(controls.some((each) => each.classes.includes('lucide-locate-fixed'))).toBe(true);
    // A roll is a roll, never a control
    const both = (nodes: readonly DrawnNode[]): DrawnElement[] => nodes.flatMap((node) => (typeof node === 'string' ? [] : [...(node.press !== undefined && node.roll !== undefined ? [node] : []), ...both(node.k ?? [])]));
    expect(both(drawn.nodes)).toEqual([]);
  });

  it('changes the token\'s resource as the GM\'s click on its step does, and locates the token', async () => {
    const scene = hagScene();
    const { started, phone, id, drawn } = await showingHag(scene);
    session = started;
    await phone.say({ t: 'statblock-press', id: 1, statblock: id, drawing: drawn.drawing!, press: control(drawn.nodes, 'lucide-minus') });
    expect(await pressAnswerTo(started, phone, 1)).toBeNull();
    expect(scene.updateToken).toHaveBeenCalledTimes(1);
    await phone.say({ t: 'statblock-press', id: 2, statblock: id, drawing: drawn.drawing!, press: control(drawn.nodes, 'lucide-locate-fixed') });
    expect(await pressAnswerTo(started, phone, 2)).toBeNull();
    expect(scene.locateToken).toHaveBeenCalledTimes(1);
  });

  it('presses once for a press id sent again, and refuses a control the drawing does not hold or another drawing', async () => {
    const scene = hagScene();
    const { started, phone, id, drawn } = await showingHag(scene);
    session = started;
    const minus = control(drawn.nodes, 'lucide-minus');
    for (let sent = 0; sent < 5; sent++) await phone.say({ t: 'statblock-press', id: 7, statblock: id, drawing: drawn.drawing!, press: minus });
    await vi.waitFor(async () => {
      await started.rig.settle();
      expect(pressAnswers(phone)).toHaveLength(5);
    });
    expect(scene.updateToken).toHaveBeenCalledTimes(1);
    await phone.say({ t: 'statblock-press', id: 8, statblock: id, drawing: drawn.drawing!, press: controlsIn(drawn.nodes).length });
    expect(await pressAnswerTo(started, phone, 8)).toBe('changed');
    await phone.say({ t: 'statblock-press', id: 9, statblock: id, drawing: drawn.drawing! + 1, press: minus });
    expect(await pressAnswerTo(started, phone, 9)).toBe('changed');
    expect(scene.updateToken).toHaveBeenCalledTimes(1);
  });

  it(`presses a burst of ${CONTROL_BURST} at once and refuses the rest as too fast`, async () => {
    const scene = hagScene();
    const { started, phone, id, drawn } = await showingHag(scene);
    session = started;
    const locate = control(drawn.nodes, 'lucide-locate-fixed');
    for (let press = 1; press <= CONTROL_BURST + 3; press++) await phone.say({ t: 'statblock-press', id: press, statblock: id, drawing: drawn.drawing!, press: locate });
    await vi.waitFor(async () => {
      await started.rig.settle();
      expect(pressAnswers(phone)).toHaveLength(CONTROL_BURST + 3);
    });
    expect(pressAnswers(phone).map((answer) => answer.refused)).toEqual([...Array<null>(CONTROL_BURST).fill(null), 'too-fast', 'too-fast', 'too-fast']);
    expect(scene.locateToken).toHaveBeenCalledTimes(CONTROL_BURST);
  });

  it('shows the tab a device pressed, as the GM\'s click on it does', async () => {
    const { started, phone, id } = await showingHag(hagScene(), spellcaster);
    session = started;
    // The template is read from the vault after the first drawing.
    const drawn = await heardBy(started.rig, phone, 'statblock', (each) => each.id === id && tabsIn(each.nodes).length > 0);
    const tabs = tabsIn(drawn.nodes);
    expect(tabs).toEqual([{ text: 'Cantrips (at will)', press: expect.any(Number) }, { text: '1st level (2 slots)', press: expect.any(Number) }]);
    expect(drawn.nodes.map(textIn).join('')).toContain('mage hand');
    await phone.say({ t: 'statblock-press', id: 1, statblock: id, drawing: drawn.drawing!, press: tabs[1]!.press! });
    expect(await pressAnswerTo(started, phone, 1)).toBeNull();
    const shown = await heardBy(started.rig, phone, 'statblock', (each) => each.id === id && each.drawing! > drawn.drawing!);
    expect(shown.nodes.map(textIn).join('')).toContain('charm person');
    expect(shown.nodes.map(textIn).join('')).not.toContain('mage hand');
  });
});
