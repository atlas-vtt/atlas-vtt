import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkWriter } from '../../../src/app/services/noteText/playerLinks';
import { playerText } from '../../../src/app/services/noteText/playerText';
import { placesNamedIn, withoutLinesOf } from '../../../src/app/services/noteText/lastLook';

const leads = { note: () => null, image: () => false };
const NOTE = 'Fair.\n[[GM/Orlok (1)|the baron]] and [him](<GM/My notes/Orlok.md>) <img src="gm/heir.png">\nwords.';

afterEach(() => vi.restoreAllMocks());

describe('the last look at a text before it leaves', () => {
  it.each(['GM/Orlok (1)', 'GM/My notes/Orlok', 'gm/heir.png'])('leaves out a line that still names %s, whatever wrote it, and tells the GM\'s console once without its words', (place) => {
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(LinkWriter.prototype, 'write').mockReturnValue(`Fair.\nsee ${place}|the baron\nwords.`);
    expect(playerText(NOTE, leads, 0).text).toBe('Fair.\nwords.');
    expect(playerText(NOTE, leads, 0).text).toBe('Fair.\nwords.');
    expect(told.mock.calls.flat().join()).not.toMatch(/Orlok|heir|baron/);
    expect(told.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('finds what a note names without reading it, web addresses and mere words aside', () => {
    expect([...placesNamedIn('[[Orlok]] [[a/b]] [x](https://a.b/c.png) [[GM/Orlok#Lair|y]] [z](GM%2FInn%20old.md "t") <a title=\'n\' href="GM/plan.md">')]).toEqual(['GM/Orlok', 'GM%2FInn%20old.md', 'GM/Inn old', 'GM/plan']);
  });

  it('leaves a text without any such line as it is', () => {
    expect(withoutLinesOf('a\nb', ['GM/x'])).toBe('a\nb');
  });
});
