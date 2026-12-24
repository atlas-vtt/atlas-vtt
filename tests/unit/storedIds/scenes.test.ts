/**
 * The ids a scene's file (`.atlasmap`) names apart from the game systems' and the icons'. Each list
 * is written out, so a renamed id fails here instead of a scene losing what it stored under it.
 */
import { describe, it } from 'vitest';
import { WEATHER_KINDS } from '../../../src/app/lighting/sceneWeather';
import { PIN_LINK_KINDS } from '../../../src/app/types/pinLinkTypes';
import { expectStoredIds } from './storedIdList';

/** The kinds of weather a scene's `weather` names. */
const WEATHER_KIND_IDS = [
  'snow',
  'rain',
  'embers',
  'sand',
  'clouds',
  'mist',
];

/** The kinds of link a pin's `link` names beside its note. */
const PIN_LINK_KIND_IDS = [
  'book-page',
];

describe('ids that scene files name: a list only grows, and no id on it is renamed or removed', () => {
  it('keeps every kind of weather, which a scene stores as its weather', () => {
    expectStoredIds(
      { what: 'Weather kinds', namedBy: 'Scene files (`.atlasmap`), in their `weather`' },
      WEATHER_KINDS,
      WEATHER_KIND_IDS,
    );
  });

  it('keeps every kind of link a pin stores beside its note', () => {
    expectStoredIds(
      { what: 'Pin link kinds', namedBy: 'Scene files (`.atlasmap`), in a pin\'s `link`' },
      PIN_LINK_KINDS,
      PIN_LINK_KIND_IDS,
    );
  });
});
