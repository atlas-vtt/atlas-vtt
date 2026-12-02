import React from "react"
import { Cloud, CloudFog, CloudRain, Flame, Snowflake, Sun, Wind } from "lucide-react"
import { t } from '../../../i18n'
import { WEATHER_START, type SceneWeather, type WeatherKind } from "../../../lighting/sceneWeather"
import { useAtlasStore } from "../../../react/ViewStoreContext"
import { DropdownSliderRow } from "../primitives/DropdownSliderRow"
import { SegmentedControl, type SegmentedOption } from "../primitives/SegmentedControl"

type WeatherChoice = WeatherKind | 'none'

const option = (value: WeatherChoice, name: string, icon: React.ReactNode): SegmentedOption<WeatherChoice> => ({ value, label: '', icon, ariaLabel: name, hint: name })

const WEATHER_OPTIONS: readonly SegmentedOption<WeatherChoice>[] = [
  option('none', t('sceneLight.weather.none'), <Sun />),
  option('snow', t('sceneLight.weather.snow'), <Snowflake />),
  option('rain', t('sceneLight.weather.rain'), <CloudRain />),
  option('embers', t('sceneLight.weather.embers'), <Flame />),
  option('sand', t('sceneLight.weather.sand'), <Wind />),
  option('clouds', t('sceneLight.weather.clouds'), <Cloud />),
  option('mist', t('sceneLight.weather.mist'), <CloudFog />),
]

/** Arrows by eighths of a turn, from up the map clockwise: the way the wind blows. */
const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖']

/** A direction as degrees and the arrow nearest to it. */
export function windText(degrees: number): string {
  return `${degrees}° ${ARROWS[Math.round(degrees / 45) % 8]}`
}

/**
 * The scene's weather in the lighting tool's menu: its kind, and where and how hard the wind
 * blows (the wind's two sliders side by side) and how much of the weather there is. Each step of a slider shows on the map at once and
 * is saved with the scene, never an undo step. Without weather the sliders keep their place, disabled.
 */
export function SceneWeatherSection(): React.ReactElement {
  const weather = useAtlasStore((state) => state.weather)
  const setSceneWeather = useAtlasStore((state) => state.setSceneWeather)
  const shown = weather ?? WEATHER_START
  const change = (changes: Partial<SceneWeather>): void => {
    if (weather) setSceneWeather({ ...weather, ...changes })
  }
  return (
    <div className="atlas-dropdown-section atlas-scene-weather">
      <SegmentedControl<WeatherChoice>
        value={weather?.kind ?? 'none'}
        options={WEATHER_OPTIONS}
        ariaLabel={t('sceneLight.weather')}
        onChange={(kind) => setSceneWeather(kind === 'none' ? null : { ...shown, kind })}
      />
      <div className="atlas-scene-weather__wind">
        <DropdownSliderRow label={t('sceneLight.weather.direction')} value={Math.round(shown.direction / 5) * 5} min={0} max={355} step={5} format={windText}
          disabled={!weather} onChange={(direction) => change({ direction })} />
        <DropdownSliderRow label={t('sceneLight.weather.speed')} value={Math.round(shown.speed * 100)} min={0} max={100} unit="%"
          disabled={!weather} onChange={(percent) => change({ speed: percent / 100 })} />
      </div>
      <DropdownSliderRow label={t('sceneLight.weather.density')} value={Math.round(shown.density * 100)} min={0} max={100} unit="%"
        disabled={!weather} onChange={(percent) => change({ density: percent / 100 })} />
    </div>
  )
}
