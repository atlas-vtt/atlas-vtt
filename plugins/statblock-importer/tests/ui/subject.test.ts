import { describe, expect, it } from 'vitest';
import type { CheckItem } from '../../src/ui/scan/book/checkQueue';
import { armedValue, subjectOf, type SubjectGround } from '../../src/ui/scan/book/subject';
import { initialViewer, viewerReducer, type ViewerState } from '../../src/ui/scan/book/viewerState';

const BOX = { parts: [{ page: 2, rect: [320, 420, 580, 700] as const }], certainty: 0.5 };
/** Aboleth on page 1 is in doubt about its hit points and its name; teaching asks about its speed. */
const ITEMS: readonly CheckItem[] = [{ statblockId: 'aboleth', key: 'hp' }, { statblockId: 'aboleth', key: 'name' }, { statblockId: 'aboleth', key: 'speed' }];
const SPEED: CheckItem = { statblockId: 'aboleth', key: 'speed' };

const viewer = (...actions: Parameters<typeof viewerReducer>[1][]): ViewerState => actions.reduce(viewerReducer, initialViewer(1));
const ground = (over: Partial<SubjectGround> = {}): SubjectGround => ({ viewer: viewer(), pages: [1, 2], shownId: 'aboleth', box: null, asked: SPEED, items: ITEMS, ...over });
const ARMED = { type: 'point', statblockId: 'aboleth', key: 'cr', turn: 1 } as const;

describe('what the screen is about', () => {
  it('(a) is the value the user armed, over teaching\'s box question in view and its value question, and that value is armed', () => {
    const subject = subjectOf(ground({ viewer: viewer(ARMED), box: BOX }));
    expect([subject, armedValue(subject)]).toEqual([{ kind: 'own', statblockId: 'aboleth', key: 'cr', followUp: null }, { statblockId: 'aboleth', key: 'cr' }]);
  });

  it('(a) is the value whose drag left something open, which arms nothing', () => {
    const subject = subjectOf(ground({ viewer: viewer(ARMED, { type: 'card', card: { statblockId: 'aboleth', key: 'cr', followUp: { kind: 'no-text' } } }), box: BOX }));
    expect([subject?.kind, armedValue(subject)]).toEqual(['own', null]);
  });

  it('(b) is the box question teaching asks while its page is in view, over the value question of the statblock shown', () => {
    expect(subjectOf(ground({ box: BOX }))).toEqual({ kind: 'box', candidate: BOX });
    expect(armedValue(subjectOf(ground({ box: BOX })))).toBeNull();
    expect(subjectOf(ground({ box: BOX, pages: [3, 4], shownId: null }))).toBeNull();
    expect(subjectOf(ground({ box: BOX, viewer: viewer({ type: 'addBox', for: 'adjust' }) }))).toBeNull();
    expect(subjectOf(ground({ box: BOX, viewer: viewer({ type: 'addBox', for: 'teach' }) }))?.kind).toBe('box');
  });

  it('(c) is the value question of the statblock shown: teaching\'s, which is armed, else its first value in doubt, which is not', () => {
    const asked = subjectOf(ground());
    expect([asked, armedValue(asked)]).toEqual([{ kind: 'value', statblockId: 'aboleth', key: 'speed', asked: true }, { statblockId: 'aboleth', key: 'speed' }]);
    const doubted = subjectOf(ground({ asked: null }));
    expect([doubted, armedValue(doubted)]).toEqual([{ kind: 'value', statblockId: 'aboleth', key: 'hp', asked: false }, null]);
  });

  it('(c) stands for teaching\'s own arming of its question, which is no subject of the user\'s', () => {
    expect(subjectOf(ground({ viewer: viewer({ type: 'teachArm', value: SPEED as { statblockId: string; key: string } }) }))?.kind).toBe('value');
  });

  it('is nothing while tokens are drawn, and no value while a statblock\'s box is drawn', () => {
    expect(subjectOf(ground({ viewer: viewer({ type: 'mode', mode: 'tokens' }) }))).toBeNull();
    expect(subjectOf(ground({ viewer: viewer({ type: 'addBox', for: 'add' }) }))).toBeNull();
  });
});

describe('the user\'s own subject in the viewer', () => {
  const own = viewer(ARMED);

  it('ends when the user turns to something else: a turn of the view, another statblock shown', () => {
    for (const turned of [viewerReducer(own, { type: 'goto', page: 2, pageCount: 9, show: 'goblin' }), viewerReducer(own, { type: 'goto', page: 1, pageCount: 9 }), viewerReducer(own, { type: 'hover', id: 'goblin' })]) {
      expect([turned.tool.kind, turned.card]).toEqual(['browse', null]);
    }
    const open = viewerReducer(viewerReducer(own, { type: 'dragEnd' }), { type: 'card', card: { statblockId: 'aboleth', key: 'cr', followUp: { kind: 'no-text' } } });
    expect(viewerReducer(open, { type: 'hover', id: 'goblin' }).card).toBeNull();
    expect(viewerReducer(own, { type: 'hover', id: 'aboleth' }).tool.kind).toBe('point');
  });

  it('ends when its value is answered, by its field: an answer to a part of it, or to every value of its statblock', () => {
    expect(viewerReducer(own, { type: 'answered', statblockId: 'aboleth', key: 'cr.1' }).tool.kind).toBe('browse');
    expect(viewerReducer(own, { type: 'answered', statblockId: 'aboleth', key: null }).tool.kind).toBe('browse');
    expect(viewerReducer(own, { type: 'answered', statblockId: 'aboleth', key: 'crew' }).tool.kind).toBe('point');
    expect(viewerReducer(own, { type: 'answered', statblockId: 'goblin', key: 'cr' }).tool.kind).toBe('point');
    const open = viewer({ type: 'card', card: { statblockId: 'aboleth', key: 'stats', followUp: { kind: 'no-text' } } });
    expect(viewerReducer(open, { type: 'answered', statblockId: 'aboleth', key: 'stats.5' }).card).toBeNull();
  });

  it('is never taken by teaching, nor its drag under way or its follow-up; teaching arms and lets go of its own arming only', () => {
    const value = { statblockId: 'aboleth', key: 'speed' };
    expect(viewerReducer(own, { type: 'teachArm', value }).tool).toEqual(own.tool);
    const dragging = viewer({ type: 'teachArm', value: { statblockId: 'aboleth', key: 'name' } }, { type: 'dragStart', page: 1, at: { x: 1, y: 1 } });
    expect(viewerReducer(dragging, { type: 'teachArm', value }).tool).toEqual(dragging.tool);
    const open = viewer({ type: 'card', card: { statblockId: 'aboleth', key: 'cr', followUp: { kind: 'no-text' } } });
    expect(viewerReducer(open, { type: 'teachArm', value }).tool.kind).toBe('browse');
    const taught = viewer({ type: 'teachArm', value });
    expect(taught.tool).toEqual({ kind: 'point', statblockId: 'aboleth', key: 'speed', drag: null, by: 'teaching' });
    expect(viewerReducer(taught, { type: 'teachArm', value: null }).tool.kind).toBe('browse');
    expect(viewerReducer(own, { type: 'teachArm', value: null }).tool).toEqual(own.tool);
  });
});
