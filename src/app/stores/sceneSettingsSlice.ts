/** What a scene is set to besides what stands on it (its moods, its fog's look, its weather) in the view store: saved with the scene, never an undo step. */

import type { FogLook } from '../fog/fogLook';
import { readSceneWeather, type SceneWeather } from '../lighting/sceneWeather';
import type { SceneSound } from '../sound/soundTypes';
import { readSceneSound } from '../soundLibrary/sceneSound';

export interface SceneSettingsSlice {
  /** Links the scene to its moods; nothing to link clears the field. */
  setSceneSound: (sound: SceneSound | null) => void;
  /** What the fog looks like where it covers. */
  setFogLook: (look: FogLook) => void;
  /** Sets the scene's weather (null: none); a value out of range is brought into it. */
  setSceneWeather: (weather: SceneWeather | null) => void;
}

interface SceneSettingsDraft {
  sound: SceneSound | null;
  fogLook: FogLook;
  weather: SceneWeather | null;
}

type ImmerSet = (fn: (draft: SceneSettingsDraft) => void) => void;

export function createSceneSettingsActions(set: ImmerSet): SceneSettingsSlice {
  return {
    setSceneSound: (sound) => set((draft) => { draft.sound = readSceneSound(sound); }),
    setFogLook: (look) => set((draft) => { draft.fogLook = look; }),
    setSceneWeather: (weather) => set((draft) => { draft.weather = readSceneWeather(weather); }),
  };
}
