// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { FakeSession, sampleTemplate } from './editorKit';
import { mountEditor, tileOptions } from './sidePanesKit';

const flag = vi.hoisted(() => ({ on: false }));
vi.mock('../../../../src/app/account/tokenStore', async (original) => ({
  ...await original<typeof import('../../../../src/app/account/tokenStore')>(),
  onlinePlayAvailable: (): boolean => flag.on,
}));

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
  Element.prototype.scrollIntoView = vi.fn();
  Range.prototype.getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 40, 16);
});
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
beforeEach(() => { flag.on = false; });
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

const EXTRA_FIELDS: TemplateField[] = [
  { key: 'major', label: 'Major', type: 'number' },
  { key: 'severe', label: 'Severe', type: 'number' },
  { key: 'spells', label: 'Spells', type: 'spells' },
];
const EXTRA_BLOCKS: TemplateBlock[] = [
  { id: 'metric01', type: 'metric', heading: 'Thresholds', fields: ['major', 'severe'] },
];

function richTemplate(): StatblockTemplate {
  const sample = sampleTemplate();
  return { ...sample, fields: [...sample.fields, ...EXTRA_FIELDS], layout: { ...sample.layout, blocks: [...sample.layout.blocks, ...EXTRA_BLOCKS] } };
}

const players = (options: HTMLElement): HTMLElement | null => within(options).queryByRole('combobox', { name: 'Players' });

function choose(container: HTMLElement, option: string): void {
  fireEvent.click(within(container).getByRole('combobox', { name: 'Players' }));
  fireEvent.click(within(container).getByRole('option', { name: option }));
}

describe('the Players row of a tile\'s Options', () => {
  it('is not there while online play is off, on a Value or a Metric', () => {
    const { frame } = mountEditor(new FakeSession(richTemplate()));
    fireEvent.click(frame('stat-ac1'));
    expect(players(tileOptions())).toBeNull();
    expect(document.body.textContent).not.toContain('Players');
    fireEvent.click(frame('metric01'));
    expect(players(tileOptions())).toBeNull();
  });

  it('sets what players may do with a value, the default first, in one step, storing only the exception', () => {
    flag.on = true;
    const session = new FakeSession(richTemplate());
    const { frame } = mountEditor(session);
    fireEvent.click(frame('stat-ac1'));
    const options = tileOptions();
    expect(players(options)!.textContent).toContain('Can edit');
    fireEvent.click(players(options)!);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Can edit', 'Can see', 'Hidden']);
    fireEvent.click(screen.getByRole('option', { name: 'Hidden' }));
    const steps = session.steps;
    expect(session.template.players).toEqual({ ac: 'hidden' });
    choose(tileOptions(), 'Can edit');
    expect(session.template.players).toBeUndefined();
    expect(session.steps).toBe(steps + 1);
  });

  it('says of a value players may change that one with a comment in it is only read', () => {
    flag.on = true;
    const { frame } = mountEditor(new FakeSession(richTemplate()));
    fireEvent.click(frame('stat-ac1'));
    const words = /only read a value with a %%comment%%/;
    expect(within(tileOptions()).getByText(words)).toBeDefined();
    choose(tileOptions(), 'Can see');
    expect(within(tileOptions()).queryByText(words)).toBeNull();
  });

  it('gives a Metric Options that set all its numbers at once', () => {
    flag.on = true;
    const session = new FakeSession(richTemplate());
    const { frame } = mountEditor(session);
    fireEvent.click(frame('metric01'));
    choose(tileOptions(), 'Can see');
    expect(session.template.players).toEqual({ major: 'read', severe: 'read' });
  });

  it('puts a tile on the players\' Abilities page and back on their Sheet, storing only the exception', () => {
    flag.on = true;
    const session = new FakeSession(richTemplate());
    const { frame } = mountEditor(session);
    const page = (): HTMLElement => within(tileOptions()).getByRole('radiogroup', { name: 'Players\' page' });
    const stored = (): unknown => session.template.layout.blocks.find((block) => block.id === 'metric01')?.playerPage;
    fireEvent.click(frame('metric01'));
    fireEvent.click(within(page()).getByRole('radio', { name: 'Abilities' }));
    expect(stored()).toBe('abilities');
    fireEvent.click(within(page()).getByRole('radio', { name: 'Sheet' }));
    expect(stored()).toBeUndefined();
  });

  it('says that players miss a tile worked out from a value hidden from them, and names the value', () => {
    flag.on = true;
    const template = richTemplate();
    const worked: TemplateBlock = { id: 'worked01', type: 'metric', heading: 'Danger', fields: ['major'], whenEmpty: 'fallback', fallback: '{severe}' };
    const session = new FakeSession({ ...template, layout: { ...template.layout, blocks: [...template.layout.blocks, worked] } });
    const { frame } = mountEditor(session);
    fireEvent.click(frame('worked01'));
    expect(tileOptions().textContent).not.toContain('Severe, which is hidden');
    cleanup();
    const hiding = new FakeSession({ ...session.template, players: { severe: 'hidden' } });
    fireEvent.click(mountEditor(hiding).frame('worked01'));
    expect(tileOptions().textContent).toContain('Players see this without the parts worked out from Severe, which is hidden from them.');
  });
});
