import { describe, expect, it } from 'vitest';
import type { CheckItem } from '../../src/ui/scan/book/checkQueue';
import { armedValue, subjectOf, type SubjectGround } from '../../src/ui/scan/book/subject';
import { initialViewer, viewerReducer, type ViewerState } from '../../src/ui/scan/book/viewerState';

/** Teaching asks whether Aboleth is a statblock. */
const BOX: CheckItem = { statblockId: 'aboleth', key: null };
/** Aboleth on page 1 is in doubt about its hit points and its name; teaching asks about its speed. */
const ITEMS: readonly CheckItem[] = [{ statblockId: 'aboleth', key: 'hp' }, { statblockId: 'aboleth', key: 'name' }, { statblockId: 'aboleth', key: 'speed' }];
const SPEED: CheckItem = { statblockId: 'aboleth', key: 'speed' };

const viewer = (...actions: Parameters<typeof viewerReducer>[1][]): ViewerState => actions.reduce(viewerReducer, initialViewer(1));
const ground = (over: Partial<SubjectGround> = {}): SubjectGround => ({ viewer: viewer(), shownId: 'aboleth', asked: SPEED, items: ITEMS, ...over });
const ARMED = { type: 'point', statblockId: 'aboleth', key: 'cr', turn: 1 } as const;

describe('what the screen is about', () => {
  it('(a) is the value the user armed, over the questions about the statblock shown, and that value is armed', () => {
    const subject = subjectOf(ground({ viewer: viewer(ARMED), asked: BOX }));
    expect([subject, armedValue(subject)]).toEqual([{ kind: 'own', statblockId: 'aboleth', key: 'cr', followUp: null }, { statblockId: 'aboleth', key: 'cr' }]);
  });

  it('(a) is the value whose drag left something open, which arms nothing', () => {
    const subject = subjectOf(ground({ viewer: viewer(ARMED, { type: 'card', card: { statblockId: 'aboleth', key: 'cr', followUp: { kind: 'no-text' } } }), asked: BOX }));
    expect([subject?.kind, armedValue(subject)]).toEqual(['own', null]);
  });

  it('(b) is the question whether the statblock shown is one, over its values, and waits while another is shown', () => {
    expect(subjectOf(ground({ asked: BOX }))).toEqual({ kind: 'box', statblockId: 'aboleth' });
    expect(armedValue(subjectOf(ground({ asked: BOX })))).toBeNull();
    expect(subjectOf(ground({ asked: BOX, shownId: 'goblin' }))).toBeNull();
    expect(subjectOf(ground({ asked: BOX, viewer: viewer({ type: 'addBox' }) }))).toBeNull();
  });

  it('(c) is the value question of the statblock shown, teaching\'s, else its first value in doubt; neither arms the page', () => {
    const asked = subjectOf(ground());
    expect([asked, armedValue(asked)]).toEqual([{ kind: 'value', statblockId: 'aboleth', key: 'speed' }, null]);
    expect(subjectOf(ground({ asked: null }))).toEqual({ kind: 'value', statblockId: 'aboleth', key: 'hp' });
  });

  it('is nothing while tokens are drawn, and no value while a statblock\'s box is drawn', () => {
    expect(subjectOf(ground({ viewer: viewer({ type: 'mode', mode: 'tokens' }) }))).toBeNull();
    expect(subjectOf(ground({ viewer: viewer({ type: 'addBox' }) }))).toBeNull();
  });
});

describe('the user\'s own subject in the viewer', () => {
  const own = viewer(ARMED);

  it('ends when the user turns to something else: a turn of the view, another statblock shown', () => {
    for (const turned of [viewerReducer(own, { type: 'goto', page: 2, pageCount: 9, show: 'goblin' }), viewerReducer(own, { type: 'goto', page: 1, pageCount: 9 }), viewerReducer(own, { type: 'select', id: 'goblin' })]) {
      expect([turned.tool.kind, turned.card]).toEqual(['browse', null]);
    }
    const open = viewerReducer(viewerReducer(own, { type: 'dragEnd' }), { type: 'card', card: { statblockId: 'aboleth', key: 'cr', followUp: { kind: 'no-text' } } });
    expect(viewerReducer(open, { type: 'select', id: 'goblin' }).card).toBeNull();
    expect(viewerReducer(own, { type: 'select', id: 'aboleth' }).tool.kind).toBe('point');
  });

  it('ends when its value is answered, by its field: an answer to a part of it, or to every value of its statblock', () => {
    expect(viewerReducer(own, { type: 'answered', statblockId: 'aboleth', key: 'cr.1' }).tool.kind).toBe('browse');
    expect(viewerReducer(own, { type: 'answered', statblockId: 'aboleth', key: null }).tool.kind).toBe('browse');
    expect(viewerReducer(own, { type: 'answered', statblockId: 'aboleth', key: 'crew' }).tool.kind).toBe('point');
    expect(viewerReducer(own, { type: 'answered', statblockId: 'goblin', key: 'cr' }).tool.kind).toBe('point');
    const open = viewer({ type: 'card', card: { statblockId: 'aboleth', key: 'stats', followUp: { kind: 'no-text' } } });
    expect(viewerReducer(open, { type: 'answered', statblockId: 'aboleth', key: 'stats.5' }).card).toBeNull();
  });
});
