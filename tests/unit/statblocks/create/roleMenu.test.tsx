import { describe, expect, it, vi } from 'vitest';
import type { LibraryTemplate, TemplateLookup } from '../../../../src/app/statblocks/model/resolvedTypes';
import { createStatblockMenuEntry } from '../../../../src/app/statblocks/editor/create/RoleMenu';
import { roleChoicesOf } from '../../../../src/app/statblocks/editor/create/roleChoices';
import type { TemplateOffer } from '../../../../src/app/statblocks/editor/create/templateOffers';

const named = (name: string): LibraryTemplate => ({ name } as LibraryTemplate);
const LOOKUP: TemplateLookup = {
  get: (id) => ({ 'builtin:generic-creature': named('Creature'), 'marsh-k7m2qa': named('Marsh creature') } as Record<string, LibraryTemplate>)[id] ?? null,
};
const MONSTER: TemplateOffer = { templateId: 'marsh-k7m2qa', roleId: 'monster', label: 'Monster', detail: 'Marsh creature' };
const NPC: TemplateOffer = { templateId: 'builtin:generic-npc', roleId: 'npc', label: 'NPC', detail: 'NPC' };

describe('role choices', () => {
  it('names each role\'s template, the generic one where the library lacks it, none while the library loads', () => {
    const roles = [
      { id: 'monster', name: 'Monster', templateId: 'marsh-k7m2qa' },
      { id: 'beast', name: 'Beast', templateId: 'gone-aaaaaa' },
    ];
    expect(roleChoicesOf(roles, LOOKUP, false)).toEqual([
      { roleId: 'monster', name: 'Monster', templateName: 'Marsh creature' },
      { roleId: 'beast', name: 'Beast', templateName: 'Creature' },
    ]);
    expect(roleChoicesOf(roles, LOOKUP, true)[1]?.templateName).toBe('');
  });
});

describe('Create statblock in a context menu', () => {
  it('opens the role menu with several: each role with its template muted, never repeating the name', () => {
    const entry = createStatblockMenuEntry([MONSTER, NPC], vi.fn());
    if (entry.type !== 'submenu' || typeof entry.children === 'function') throw new Error('expected a submenu');
    expect(entry.children).toEqual([
      expect.objectContaining({ type: 'item', label: 'Monster', detail: 'Marsh creature' }),
      expect.objectContaining({ type: 'item', label: 'NPC' }),
    ]);
    expect(entry.children[1]).not.toHaveProperty('detail');
  });
});
