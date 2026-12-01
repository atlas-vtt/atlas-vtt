import { describe, expect, it } from 'vitest';
import { GENERIC_SENSES } from '../../../../src/app/gameSystems/senses/generic';
import { parseSenseDefinitions } from '../../../../src/app/gameSystems/senseValidation';
import { sharedSight } from '../../../../src/app/online/gm/sceneInputs.ts';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import type { SightRules } from '../../../../src/app/vision/sightRules';
import { resolveSenses } from '../../../../src/app/vision/tokenSenses';
import type { TokenSense } from '../../../../src/app/types/senseTypes';
import { sceneState, token } from './shareHarness.ts';

/** A collection on a game system without senses of its own, whose GM removed Darkvision from its list. */
const withoutDarkvision: SightRules = { definitions: GENERIC_SENSES.filter((sense) => sense.id !== 'darkvision'), system: GENERIC_SENSES, conditions: [] };
const restored: SightRules = { definitions: GENERIC_SENSES, system: GENERIC_SENSES, conditions: [] };

const scene: SceneState = sceneState({
  objects: {
    ...sceneState().objects,
    tokens: {
      seer: token('seer', { vision: { enabled: true, senses: [{ id: 'darkvision', range: 60 }, { id: 'blindsight', range: 10 }] } }),
      old: token('old', { vision: { enabled: true, darkvision: 60 } }),
    },
  },
});

function sent(rules: SightRules): Record<string, readonly TokenSense[]> {
  const sight = sharedSight({ state: scene, rules, shown: new Set(['seer', 'old']), tokenAlias: (id) => id, lightAlias: (id) => id });
  return Object.fromEntries(sight.tokens.map((entry) => [entry.id, entry.vision?.senses ?? []]));
}

/** What the players' page lights the scene with: the sense list as it arrives, read anew, without the GM's game system. */
function seenOnThePage(rules: SightRules, senses: readonly TokenSense[]): string[] {
  const definitions = parseSenseDefinitions(JSON.parse(JSON.stringify(rules.definitions))) ?? [];
  return resolveSenses(senses, { definitions }).map((sense) => sense.definition.id);
}

describe('a sense the GM removed from the collection\'s game system, at an online table', () => {
  it('is not sent with a token that keeps it, in a list or as an old darkvision number', () => {
    const tokens = sent(withoutDarkvision);
    expect(tokens).toEqual({ seer: [{ id: 'blindsight', range: 10 }], old: [] });
    expect(seenOnThePage(withoutDarkvision, tokens.seer!)).toEqual(['blindsight']);
  });

  it('is sent again once the GM restores it', () => {
    const tokens = sent(restored);
    expect(tokens).toEqual({ seer: [{ id: 'darkvision', range: 60 }, { id: 'blindsight', range: 10 }], old: [{ id: 'darkvision', range: 60 }] });
    expect(seenOnThePage(restored, tokens.old!)).toEqual(['darkvision']);
  });
});
