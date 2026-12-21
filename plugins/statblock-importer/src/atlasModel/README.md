# Atlas's statblock template model, copied

Atlas VTT's native statblocks (templates, the template editor) are not part of Atlas's `beta` for now; they live on the
branch `feature/statblock-editor`. The importer reads books into fields through that branch's pure template model, so it
holds a copy of it here until the editor returns to Atlas.

- **From**: `feature/statblock-editor` at commit `8bbfb59d` ("Keep the native statblock editor on its own branch").
- **Mirrors**: `src/atlasModel/<path>` is Atlas's `src/app/<path>` at that commit, byte for byte (57 files). Their imports
  are relative, so they are unchanged.
- **Closure of**: `statblocks/model/{templateTypes,templateIds,fieldKeys}`, `statblocks/format/parseTemplate`,
  `statblocks/values/{valueCoercion,valueFit,diceNotation}`, `statblocks/expressions/{pattern,patternParse,patternTypes}`,
  and the built-in templates
  (`statblocks/presets/`, `statblocks/library/builtInTemplates`) the tests and the corpus read. Outside `statblocks/` it
  takes `creatures/creatureValues.ts`, `creatures/ignoredFields.ts` and `services/statblockLinks.ts`, which are pure too
  (no Obsidian, no React).
- **Do not edit here.** A change belongs in Atlas's model on `feature/statblock-editor`, then copied again. To see whether
  a copy still equals its source:

  ```
  git show 8bbfb59d:src/app/statblocks/model/templateTypes.ts | diff - plugins/statblock-importer/src/atlasModel/statblocks/model/templateTypes.ts
  ```

- **Switching back**: once `feature/statblock-editor` is merged into Atlas, delete this folder and point the importer's
  imports at `src/app/<path>` again (the paths below `atlasModel/` are the same).
