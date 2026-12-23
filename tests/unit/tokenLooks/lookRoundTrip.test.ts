// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sceneFileHarness } from '../../helpers/sceneFileHarness';
import { RICH_SCENE_PATH, richSceneFile } from '../../fixtures/sceneFiles';
import { parseRecordFile, serializeRecord } from '../../../src/app/services/library/recordFile';
import { tokenFromFile } from '../../../src/app/resources/resourceFileFormat';

/** A token's record file as Atlas 0.23 writes it. */
const TOKEN_FILE = `{
  "atlasRecord": {
    "format": 1,
    "id": "token_1766400000000_k3j9a2b1c",
    "name": "Bog hag",
    "tags": [
      "tag_hag"
    ],
    "collection": "Fen",
    "createdAt": 1766400000000,
    "modifiedAt": 1766400123456,
    "showRing": false,
    "type": "token",
    "imagePath": "atlas-vtt/assets/token_1766400000000_bog-hag.webp",
    "size": 2,
    "thumbnailPath": "atlas-vtt/assets/thumbnails/token_1766400000000_bog-hag.webp",
    "statblockPath": "Bestiary/Bog hag.md"
  }
}`;
const TOKEN_PATH = 'atlas-vtt/collections/Fen/tokens/token_1766400000000_k3j9a2b1c.json';

/** An encounter saved from a map by Atlas 0.23: the payload older versions read, its token's whole state in it. */
const ENCOUNTER_FILE = `{
  "tokens": [
    {
      "id": "token_1766400000000_k3j9a2b1c",
      "name": "Bog hag",
      "imagePath": "atlas-vtt/assets/token_1766400000000_bog-hag.webp",
      "cell": {
        "col": 0,
        "row": 0
      },
      "offset": {
        "x": 0,
        "y": 0
      },
      "state": {
        "imagePath": "atlas-vtt/assets/token_1766400000000_bog-hag.webp",
        "kind": "character",
        "name": "Bog hag",
        "showRing": false,
        "ringColor": "#3c8a2e",
        "statblockPath": "Bestiary/Bog hag.md",
        "layer": 4,
        "hp": {
          "current": 41,
          "max": 52
        },
        "conditions": [
          "builtin:5e:poisoned"
        ]
      },
      "size": 2,
      "statblockPath": "Bestiary/Bog hag.md"
    }
  ],
  "formation": {
    "anchor": "token_1766400000000_k3j9a2b1c"
  },
  "description": "Encounter with 1 token",
  "atlasRecord": {
    "format": 1,
    "id": "encounter_1766400200000_x1y2",
    "name": "At the ford",
    "tags": [],
    "collection": "Fen",
    "createdAt": 1766400200000,
    "modifiedAt": 1766400200000,
    "type": "encounter"
  }
}`;
const ENCOUNTER_PATH = 'atlas-vtt/collections/Fen/encounters/At the ford.json';

/** A file read as a record and written again. */
function rewritten(text: string, path: string): string {
  const record = parseRecordFile(text, path)?.record;
  if (!record) throw new Error(`${path} holds no record`);
  return serializeRecord(record);
}

/** `text` with `look` put into its record (token) or into its token's state (encounter), where Atlas writes it. */
function withLook(text: string, look: unknown, at: 'record' | 'state'): string {
  const file = JSON.parse(text) as { atlasRecord: Record<string, unknown>; tokens: Array<{ state: Record<string, unknown> }> };
  if (at === 'record') file.atlasRecord = { ...file.atlasRecord, look };
  else file.tokens[0]!.state = { ...file.tokens[0]!.state, look };
  return JSON.stringify(file, null, 2);
}

const LOOK = { ring: 'ring_1766400300000_fire', colour: '#aa3300', effects: [{ picture: 'atlas-vtt/assets/embers.webp', span: 2, at: 'behind' }], glow: 0.5 };

describe('record files read and written again', () => {
  it.each([
    ['a token of an older Atlas', TOKEN_FILE, TOKEN_PATH],
    ['an encounter saved from a map by an older Atlas', ENCOUNTER_FILE, ENCOUNTER_PATH],
    ['a token with a look, a newer field of it included', withLook(TOKEN_FILE, LOOK, 'record'), TOKEN_PATH],
    ['an encounter whose token carries a look', withLook(ENCOUNTER_FILE, LOOK, 'state'), ENCOUNTER_PATH],
  ])('keep %s byte for byte', (_name, text, path) => {
    expect(rewritten(text, path)).toBe(text);
  });

  it('take a token\'s look in, without the fields this version cannot use', () => {
    const record = parseRecordFile(withLook(TOKEN_FILE, { ring: 12, colour: '#aa3300' }, 'record'), TOKEN_PATH)?.record;
    expect(record).toMatchObject({ look: { colour: '#aa3300' } });
    expect(record && 'look' in record && record.look).not.toHaveProperty('ring');
  });

  it('put a saved token on the map with the look it carries', () => {
    const file = JSON.parse(withLook(ENCOUNTER_FILE, LOOK, 'state')) as { tokens: Array<{ state: object }> };
    expect(tokenFromFile(file.tokens[0]!.state)).toMatchObject({ look: LOOK, showRing: false, resources: { hp: { current: 41, max: 52 } } });
  });
});

describe('a scene file read and saved again', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function resaved(scene: object): Promise<{ text: string; tokens: Record<string, Record<string, unknown>> }> {
    const harness = sceneFileHarness({ [RICH_SCENE_PATH]: JSON.stringify(scene) });
    await harness.open(RICH_SCENE_PATH);
    harness.store.setState({});
    await harness.save();
    const text = harness.files.get(RICH_SCENE_PATH)!;
    return { text, tokens: (JSON.parse(text) as { state: { objects: { tokens: Record<string, Record<string, unknown>> } } }).state.objects.tokens };
  }

  function sceneWithLooks(looks: Record<string, unknown>): ReturnType<typeof richSceneFile> {
    // The fixture shares its objects between calls
    const scene = structuredClone(richSceneFile());
    const tokens = (scene.state.objects as { tokens: Record<string, object> }).tokens;
    for (const [id, look] of Object.entries(looks)) tokens[id] = { ...tokens[id], look };
    return scene;
  }

  it('keeps the looks of its tokens as they were, and saves the same text once more', async () => {
    const first = await resaved(sceneWithLooks({ tok_rogue: LOOK, tok_skeleton: { ring: null } }));
    expect(first.tokens.tok_rogue!.look).toEqual(LOOK);
    expect(first.tokens.tok_skeleton!.look).toEqual({ ring: null });

    const again = await resaved(JSON.parse(first.text) as object);
    expect(again.text).toBe(first.text);
  });

  it('holds tokens without a look exactly as an older Atlas wrote them', async () => {
    const before = (richSceneFile().state.objects as { tokens: Record<string, object> }).tokens;
    const { tokens } = await resaved(richSceneFile());
    expect(Object.keys(tokens)).toEqual(Object.keys(before));
    for (const token of Object.values(tokens)) expect(token).not.toHaveProperty('look');
  });
});
