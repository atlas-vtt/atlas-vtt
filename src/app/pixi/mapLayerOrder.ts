/**
 * Where the viewport's layers stand that the lighting must not darken. The lighting composite
 * (`LIGHTING_Z_INDEX`, 90) lights everything beneath it like the floor, so marks and tools left
 * at the default zIndex of 0 sank into the dark with the map. These stand above it, below the
 * tokens' nameplates and bars (`TOKEN_UI_Z_INDEX`, 100). The grid stays beneath the tokens and is
 * drawn unlit by the composite itself (`GridMark`). Drawings and texts are no marks of the GM's
 * but part of the scene: both their layers lie under the lighting.
 */
export const MAP_LAYER_Z = {
  /** The map image, beneath everything. */
  mapImage: -2,
  /** Water, lava and acid moving on the map image, beneath the grid and all the lighting lights after the map. */
  liquids: -1,
  /**
   * Another floor's map, see-through, while the GM places the floor shown over it (Position floor):
   * above the floor's own map and liquids, below its drawings, grid and tokens.
   */
  floorGhost: -0.75,
  /**
   * Drawings and texts put on the map: above the map image and its liquids, under the grid, the
   * measured areas and the tokens, so a filled room keeps its grid lines and the lighting lights
   * it like the floor.
   */
  annotationsOnMap: -0.5,
  /**
   * The bodies of measured areas (their wash, the cells they cover, their outline): lit like the
   * floor and covered by the tokens. The grid and the tokens stand at 0 too and lie in the order
   * they were added, so the layer is put between them (`placeUnderTokens`).
   */
  measureBodies: 0,
  /**
   * Drawings and texts above the tokens, in their one order: over the tokens and still under the
   * lighting (90), which lights them like the floor. So players see a drawing, a stamp or a text
   * only where they see or remember the map, as with the tokens' art, and never in a room nobody
   * has seen. Unlit, they showed everything the GM drew behind walls.
   */
  annotations: 80,
  /**
   * The scene's weather (snow, rain, embers, sand, clouds, mist): over the tokens and the drawings,
   * under the lighting (90), which lights and hides it like the floor, so players see weather only
   * where they see or remember the ground, and under the fog (1000).
   */
  weather: 85,
  /** The cells under tokens being placed by hand, and their ripples when put down (GM only). */
  placementCells: 91,
  /** The hover, press and Shift-preview highlight of linked hexes (GM only). */
  hexLinks: 92,
  /** Stairs between levels: their outlines and badges, and the editor's corners (GM only). */
  levelLinks: 93,
  /**
   * Weather that glows by itself (embers): above the lighting and the roof, kept to the ground the
   * lighting's picture shows (`createGlowMask`), below the turn marker, the pins and the fog.
   */
  weatherGlow: 93.5,
  /** The marker on the token whose turn it is: above the lighting, below the tokens' bars. */
  turn: 96,
  /** Note pins (GM only). */
  pins: 98,
  /** The selection frame and the marquee or lasso being drawn. */
  selection: 99,
  /** The ruler being drawn and the measurements left on the map. */
  measure: 99,
  /** The grid alignment tool's points, edges and cursor. */
  gridAlignment: 99,
  /** The button above a group selection that turns it: above the tokens' bars, which must not cover it. */
  groupRotate: 101,
  /** The chevrons of tokens a Shift-drag turns (GM only): above the tokens' bars, which a token facing down points at. */
  facing: 101,
  /** The panel, name and bars of the token the pointer reads: above every button of the selection beside it. */
  readTokenHud: 102,
  /** What the Draw tool shows around drawings and texts (handles, frames, the mark of what a press places, the eraser's ring): above the lighting, below the fog. */
  annotationChrome: 900,
  /**
   * The names of pins: above the fog (1000), so a name is never cut off by it. A name shows only
   * where its pin does: every pin for the GM, for players only pins out of the fog (`PlayerPins`).
   */
  pinNames: 1010,
  /**
   * The ring over a party token under committed fog (`FoggedPartyRings`): above the fog, so everyone at the
   * table (GM, player window, online players) sees where the party's token stands though the fog covers it.
   */
  foggedParty: 1005,
  /** Tokens being placed by hand (GM only): above everything on the map but the laser. */
  placement: 1100,
  /** The ring that closes around a finger whose press becomes a long press (never in the players' picture). */
  longPressRing: 1150,
} as const;
