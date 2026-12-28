import { describe, expect, it } from 'vitest';
import type { GmMessage, MarksMessage } from '../../../../src/app/online/protocol/index.ts';
import { CURSOR_KEEPALIVE_MS } from '../../../../src/app/online/protocol/index.ts';
import { MarksOut, type MarksFor } from '../../../../src/app/online/gm/marksOut.ts';

const ANA = 'a'.repeat(20);
const BEN = 'b'.repeat(20);

/** Marks holding the GM's areas `areas` (a kept circle each), and a cursor where `cursor` is set. */
function marks(areas: number, cursor = false): MarksMessage {
  const kept = Array.from({ length: areas }, (_, index) => ({ shape: 'circle' as const, points: [{ x: index, y: 0 }, { x: index + 1, y: 0 }] }));
  return { t: 'marks', scene: 's', lasers: [], measures: areas === 0 ? [] : [{ who: 'gm', color: '#8a5cf5', live: null, kept: [] , full: { live: null, kept } }], ...(cursor && { cursors: [{ who: 'gm', at: [1, 1], pts: [] }] }) } as MarksMessage;
}

interface Heard { readonly to: string | undefined; readonly areas: number }

function outbox(): { readonly out: MarksOut; readonly sent: Heard[] } {
  const sent: Heard[] = [];
  const areasOf = (body: GmMessage): number => (body.t === 'marks' ? body.measures.flatMap((entry) => entry.full?.kept ?? []).length : -1);
  const out = new MarksOut({
    send: () => {
      throw new Error('Marks go through the live lane alone.');
    },
    sendLive: (body, _key, to) => void sent.push({ to, areas: areasOf(body) }),
  });
  return { out, sent };
}

const shared = (areas: number): MarksFor[] => [{ players: 'all', body: marks(areas) }];
const apart = (ana: number, ben: number, cursor = false): MarksFor[] => [{ players: [ANA], body: marks(ana, cursor) }, { players: [BEN], body: marks(ben, cursor) }];

describe('the marks as each player is told them', () => {
  it('go once to all while the table shares one picture, and not again while nothing changed', () => {
    const { out, sent } = outbox();
    for (const areas of [0, 1, 1]) out.tell(shared(areas), 0);
    expect(sent).toEqual([{ to: undefined, areas: 1 }]);
  });

  it('go to each player whose own changed where each sees a picture of their own, also where they are alike', () => {
    const { out, sent } = outbox();
    out.tell(shared(1), 0);
    out.tell(apart(1, 2), 10);
    out.tell(apart(1, 2), 20);
    out.tell(apart(2, 2), 30);
    expect(sent).toEqual([{ to: undefined, areas: 1 }, { to: BEN, areas: 2 }, { to: ANA, areas: 2 }]);
  });

  it('give a player who joins those handed in for them now, whatever anyone was told before, and nothing to one they are not for', () => {
    const { out, sent } = outbox();
    out.tell([{ players: [ANA], body: marks(2) }], 0);
    sent.length = 0;
    out.resend([{ players: [ANA], body: marks(2) }], BEN);
    out.resend(apart(2, 1), BEN);
    out.tell(apart(2, 1), 10);
    out.resend(apart(2, 1));
    expect(sent).toEqual([{ to: BEN, areas: 1 }, { to: ANA, areas: 2 }, { to: BEN, areas: 1 }]);
  });

  it('reach everyone again once the table shares one picture after a player was given newer ones by themselves', () => {
    const { out, sent } = outbox();
    out.tell(shared(1), 0);
    out.resend(shared(2), BEN);
    out.tell(shared(1), 10);
    out.tell(shared(1), 20);
    expect(sent).toEqual([{ to: undefined, areas: 1 }, { to: BEN, areas: 2 }, { to: undefined, areas: 1 }]);
  });

  it('say that there are none only to a player who was told some: anyone else would learn that there were', () => {
    const { out, sent } = outbox();
    out.tell(apart(1, 0), 0);
    out.resend(apart(1, 0), BEN);
    out.tell(apart(0, 0), 10);
    out.resend(apart(0, 0));
    expect(sent).toEqual([{ to: ANA, areas: 1 }, { to: ANA, areas: 0 }, { to: ANA, areas: 0 }]);
  });

  it('keep a showing cursor alive for every player while nothing changes', () => {
    const { out, sent } = outbox();
    for (const now of [0, CURSOR_KEEPALIVE_MS - 1, CURSOR_KEEPALIVE_MS]) out.tell(apart(1, 2, true), now);
    expect(sent.map(({ to }) => to)).toEqual([ANA, BEN, ANA, BEN]);
  });
});
