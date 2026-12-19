import { describe, expect, it } from 'vitest';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { ArtSources, type ArtMaker } from '../../src/ui/scan/book/artSources';

/** Pictures drawn on request and settled by hand, `blob:` addresses counted as made and revoked, turns run by hand. */
function standIns(): { sources: ArtSources; drawn: Crop[]; settle: () => Promise<void>; made: string[]; revoked: string[]; turn: () => void; aborted: () => number } {
  const drawn: Crop[] = [];
  const waiting: { resolve: (blob: Blob) => void; signal: AbortSignal }[] = [];
  const made: string[] = [];
  const revoked: string[] = [];
  const later: (() => void)[] = [];
  const maker: ArtMaker = {
    vaultSrc: (path) => (path.startsWith('gone/') ? null : `app://vault/${path}`),
    cropPicture: (crop, signal) => {
      drawn.push(crop);
      return new Promise((resolve) => waiting.push({ resolve, signal }));
    },
  };
  const sources = new ArtSources(maker, {
    create: () => {
      made.push(`blob:${made.length + 1}`);
      return `blob:${made.length}`;
    },
    revoke: (url) => void revoked.push(url),
  }, (run) => void later.push(run));
  return {
    sources,
    drawn,
    made,
    revoked,
    settle: async () => {
      for (const job of waiting.splice(0)) job.resolve(new Blob(['png']));
      await Promise.resolve();
      await Promise.resolve();
    },
    turn: () => {
      for (const run of later.splice(0)) run();
    },
    aborted: () => waiting.filter((job) => job.signal.aborted).length,
  };
}

const ART = { kind: 'crop', crop: { page: 3, rect: [10, 10, 90, 90] } } as const;

describe('the addresses the book shows art by', () => {
  it('draw a page square once for everyone who shows it, and let it go once nobody does', async () => {
    const { sources, drawn, settle, made, revoked, turn } = standIns();
    const card = sources.retain(ART);
    const box = sources.retain({ kind: 'crop', crop: { page: 3, rect: [10, 10, 90, 90] } });
    expect(sources.src(ART)).toBeNull();
    await settle();
    expect([drawn.length, sources.src(ART)]).toEqual([1, 'blob:1']);
    card();
    turn();
    expect(revoked).toEqual([]);
    box();
    turn();
    expect([revoked, sources.src(ART), made]).toEqual([['blob:1'], null, ['blob:1']]);
  });

  it('keep an address shown again within the same turn', async () => {
    const { sources, drawn, settle, revoked, turn } = standIns();
    sources.retain(ART)();
    const again = sources.retain(ART);
    turn();
    await settle();
    expect([drawn.length, revoked, sources.src(ART)]).toEqual([1, [], 'blob:1']);
    again();
  });

  it('stop drawing a square nobody shows any more, and make no address for it', async () => {
    const { sources, settle, made, turn, aborted } = standIns();
    sources.retain(ART)();
    turn();
    expect(aborted()).toBe(1);
    await settle();
    expect([made, sources.src(ART)]).toEqual([[], null]);
  });

  it('show a vault picture by its resource path, and nothing for one the vault no longer has', () => {
    const { sources, drawn } = standIns();
    sources.retain({ kind: 'vault', path: 'Art/Ogre.png' });
    sources.retain({ kind: 'vault', path: 'gone/Ogre.png' });
    expect([sources.src({ kind: 'vault', path: 'Art/Ogre.png' }), sources.src({ kind: 'vault', path: 'gone/Ogre.png' }), drawn]).toEqual(['app://vault/Art/Ogre.png', null, []]);
  });

  it('revoke every address it made when the book closes', async () => {
    const { sources, settle, revoked } = standIns();
    sources.retain(ART);
    await settle();
    sources.dispose();
    expect([revoked, sources.src(ART)]).toEqual([['blob:1'], null]);
  });
});
