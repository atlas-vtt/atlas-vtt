import { describe, expect, it } from 'vitest';
import { plainDoubt } from '../../src/scanJob/doubtKind';
import { NO_TEACHING, withAnswer, withBox, withFix, withPart, type BookTeaching } from '../../src/teach/bookTeaching';
import type { TextBookReading, TextStep } from '../../src/textReader/readTextBook';
import type { TeachReply } from '../../src/worker/protocol';
import type { WorkerHost } from '../../src/worker/workerHost';
import { openBook, TEMPLATES } from './syntheticBook';

async function readText(host: WorkerHost): Promise<TextBookReading> {
  return (await host.handle({ method: 'read-text', profiles: [], templates: TEMPLATES, skip: [] })).result as TextBookReading;
}

async function teach(host: WorkerHost, teaching: BookTeaching, steps: TextStep[] = []): Promise<TeachReply> {
  const { result } = await host.handle({ method: 'teach-text', teaching, profiles: [], templates: TEMPLATES, skip: [] }, (step) => {
    steps.push(step);
    return Promise.resolve();
  });
  return result as TeachReply;
}

const names = (reply: TeachReply): string[] => reply.read.statblocks.map((statblock) => String(statblock.fields.name).toUpperCase());

describe('teaching a book by text in the worker', () => {
  it('learns from a box on the lines the last reading laid out, without laying the book out again, and reads every statblock it finds', async () => {
    const { host, names: printed } = await openBook();
    const reading = await readText(host);
    const first = reading.read?.statblocks[0];
    if (!first) throw new Error('Nothing was read.');
    const steps: TextStep[] = [];
    const reply = await teach(host, withBox(NO_TEACHING, { page: first.page, rect: first.rect }).teaching, steps);
    expect(steps).toEqual([{ pass: 'book' }]);
    expect(reply.skipped).toEqual([]);
    expect(reply.read.statblocks).toHaveLength(reply.learning.candidates.length);
    expect([...names(reply)].sort()).toEqual(printed.map((statblock) => statblock.name).sort());
    expect(reply.read.statblocks.find((statblock) => statblock.fields.name === first.fields.name)?.fields).toMatchObject({ armor: first.fields.armor, hp: first.fields.hp });
    const boxed = reply.learning.candidates.find((candidate) => candidate.parts[0]?.page === first.page && candidate.parts[0].rect.every((side, at) => side === first.rect[at]));
    expect(boxed?.certainty).toBe(1);
    expect(reply.learning.next && reply.learning.next.certainty < 1).toBe(true);
    expect(reply.learning.settled).toBe(false);
    expect(await teach(host, withBox(NO_TEACHING, { page: first.page, rect: first.rect }).teaching)).toEqual(reply);
  });

  it('lays the book out first, step by step, where no reading did since it was opened', async () => {
    const { host, pageCount, names: printed } = await openBook();
    const steps: TextStep[] = [];
    const reply = await teach(host, NO_TEACHING, steps);
    const pages = Array.from({ length: pageCount }, (_, page) => page);
    expect(steps).toEqual([...pages.map((page) => ({ pass: 'summary', page })), { pass: 'book' }, ...pages.map((page) => ({ pass: 'analyse', page })), { pass: 'book' }, { pass: 'book' }]);
    expect([...names(reply)].sort()).toEqual(printed.map((statblock) => statblock.name).sort());
    const again: TextStep[] = [];
    await teach(host, NO_TEACHING, again);
    expect(again).toEqual([{ pass: 'book' }]);
  });

  it('frames a statblock boxed in parts by its boxes: a second on its page is its frame, one on another page goes on beyond it', async () => {
    const { host } = await openBook();
    await readText(host);
    const top = { page: 1, rect: [52, 679, 198, 737] as const };
    const column = { page: 1, rect: [315, 69, 478, 124] as const };
    const later = { page: 2, rect: [300, 600, 500, 700] as const };
    const boxed = withBox(NO_TEACHING, top);
    const split = withPart(boxed.teaching, boxed.growing, column);
    const further = withPart(split.teaching, split.growing, later);
    const reply = await teach(host, further.teaching);
    const statblock = reply.read.statblocks.find((each) => each.page === 1 && each.rect[1] === 679);
    expect(statblock?.fields.name).toBe('Lantern Eel');
    expect(statblock?.continuation).toEqual(column.rect);
    expect(statblock?.furtherParts).toEqual([later]);
  });

  it('gives a box where no statblock is printed nothing read, keeps what the book was read into while no kind is taught, and leaves a candidate the user said is none out', async () => {
    const { host } = await openBook();
    const reading = await readText(host);
    const blank = { page: 5, rect: [300, 500, 500, 700] as const };
    const reply = await teach(host, withBox(NO_TEACHING, blank).teaching);
    const unread = reply.read.statblocks.find((each) => each.page === 5 && each.rect[0] === 300);
    expect(unread).toMatchObject({ fields: {}, doubts: [plainDoubt('box-not-read')] });
    expect([...names(reply)].filter((name) => name !== 'UNDEFINED').sort()).toEqual((reading.read?.statblocks ?? []).map((statblock) => String(statblock.fields.name).toUpperCase()).sort());
    const { next } = reply.learning;
    if (!next) throw new Error('Nothing was asked.');
    const refused = await teach(host, withAnswer(withBox(NO_TEACHING, blank).teaching, { candidate: next, verdict: 'no' }).teaching);
    expect(refused.read.statblocks.length).toBeLessThan(reply.read.statblocks.length);
  });

  it('sets a value typed on its own statblock only, and says so of the fix', async () => {
    const { host } = await openBook();
    const reading = await readText(host);
    const [first, second] = reading.read?.statblocks ?? [];
    if (!first || !second) throw new Error('Too little was read.');
    const statblock = { parts: [{ page: first.page, rect: first.rect }, ...(first.continuation ? [{ page: first.page, rect: first.continuation }] : [])] };
    const boxed = withBox(NO_TEACHING, { page: first.page, rect: first.rect }).teaching;
    const before = await teach(host, boxed);
    const reply = await teach(host, withFix(boxed, { statblock, key: 'hp', value: { kind: 'typed', text: '99' } }));
    const named = (read: TeachReply, name: unknown): Record<string, unknown> | undefined => read.read.statblocks.find((each) => each.fields.name === name)?.fields;
    expect(named(reply, first.fields.name)?.hp).toBe(99);
    expect(named(reply, second.fields.name)).toEqual(named(before, second.fields.name));
    expect(reply.fixes).toEqual([{ fix: 0, reach: 'statblock', contradicts: [] }]);
  });

  it('sets a value shown under another field\'s label on its own statblock alone, and empties a field the others read as it should be on its own statblock alone', async () => {
    const { host } = await openBook();
    const reading = await readText(host);
    const [first, ...others] = reading.read?.statblocks ?? [];
    const line = first?.regions?.hp?.[0];
    if (!first || !line || others.length === 0) throw new Error('Too little was read.');
    // The stat line is one span, "Armor 12 · Hit Points 18 · Speed 20", its characters about equally wide: drag over the "18".
    const printed = `Armor ${String(first.fields.armor)} \u00b7 Hit Points ${String(first.fields.hp)} \u00b7 Speed ${String(first.fields.speed)}`;
    const width = (line[2] - line[0]) / printed.length;
    const start = printed.indexOf('Hit Points ') + 'Hit Points '.length;
    const end = start + String(first.fields.hp).length;
    const over = { page: first.page, rect: [line[0] + (start + 0.3) * width, line[1], line[0] + (end - 0.3) * width, line[3]] as const };
    const statblock = { parts: [{ page: first.page, rect: first.rect }, ...(first.continuation ? [{ page: first.page, rect: first.continuation }] : [])] };
    const boxed = withBox(NO_TEACHING, { page: first.page, rect: first.rect }).teaching;
    const before = await teach(host, boxed);
    const pointed = withFix(boxed, { statblock, key: 'speed', value: { kind: 'region', words: [{ text: String(first.fields.hp), page: over.page, line: 0, rect: over.rect }] } });
    const slipped = await teach(host, pointed);
    const named = (read: TeachReply, name: unknown): Record<string, unknown> | undefined => read.read.statblocks.find((each) => each.fields.name === name)?.fields;
    expect(slipped.fixes).toEqual([{ fix: 0, reach: 'statblock', contradicts: [] }]);
    expect(named(slipped, first.fields.name)?.speed).toBe(first.fields.hp);
    for (const each of slipped.read.statblocks.filter((other) => other.fields.name !== first.fields.name)) expect(each.fields).toEqual(named(before, each.fields.name));
    const emptied = await teach(host, withFix(boxed, { statblock, key: 'armor', value: { kind: 'none' } }));
    expect(emptied.read.statblocks.filter((each) => each.fields.armor === undefined).map((each) => each.fields.name)).toEqual([first.fields.name]);
    expect(emptied.fixes).toEqual([{ fix: 0, reach: 'statblock', contradicts: [] }]);
  });

  it('forgets the lines it laid out once the book is closed', async () => {
    const { host } = await openBook();
    await readText(host);
    await host.handle({ method: 'close' });
    await expect(teach(host, NO_TEACHING)).rejects.toThrow('No PDF is open.');
  });
});
