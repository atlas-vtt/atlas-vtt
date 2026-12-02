import React, { useState } from "react"
import { Image } from "lucide-react"
import { PLAIN_FOG_LOOK, STRETCHED, TILED, FOG_TILE_SCALES, type FogLook, type FogPictureFit } from "../../../fog/fogLook"
import { t } from "../../../i18n"
import { useAtlasUI } from "../../../react/root/AtlasUIContext"
import { useAtlasStore } from "../../../react/ViewStoreContext"
import { baseName } from "../../../utils/pathUtils"
import { DropdownMenuItem } from "../primitives/DropdownMenuItem"
import { DropdownSliderRow } from "../primitives/DropdownSliderRow"
import { SegmentedControl } from "../primitives/SegmentedControl"
import { pickFogPicture } from "./fogPicturePicker"

type PictureLook = Extract<FogLook, { kind: 'picture' }>

const percent = (scale: number): number => Math.round(scale * 100)

/**
 * What the scene's fog looks like, in the fog tool's More menu: plain, or a picture of the vault
 * stretched over the map or tiled at a size. While the fog is plain the picture's rows stay in
 * place, disabled, so the menu keeps its shape; the picture chosen last comes back with Picture.
 */
export function FogLookSection({ closeMenu }: { closeMenu: () => void }): React.ReactElement {
  const { app } = useAtlasUI()
  const look = useAtlasStore((state) => state.fogLook)
  const setFogLook = useAtlasStore((state) => state.setFogLook)
  const [kept, setKept] = useState<PictureLook | null>(look.kind === 'picture' ? look : null)
  if (look.kind === 'picture' && look !== kept) setKept(look)
  const picture = look.kind === 'picture' ? look : null
  const fit = (picture ?? kept)?.fit ?? STRETCHED
  // The menu closes first: the picker is a dialog of its own
  const choose = (): void => {
    closeMenu()
    pickFogPicture(app, (path) => setFogLook({ kind: 'picture', path, fit }))
  }
  const refit = (next: FogPictureFit): void => {
    if (picture) setFogLook({ ...picture, fit: next })
  }
  return (
    <div className="atlas-dropdown-section">
      <SegmentedControl<FogLook['kind']>
        value={look.kind}
        options={[{ value: 'plain', label: t('fog.lookPlain') }, { value: 'picture', label: t('fog.lookPicture') }]}
        ariaLabel={t('fog.look')}
        onChange={(kind) => {
          if (kind === 'plain') setFogLook(PLAIN_FOG_LOOK)
          else if (kept) setFogLook(kept)
          else choose()
        }}
      />
      <DropdownMenuItem flush icon={Image} label={kept ? baseName(kept.path) : t('fog.choosePicture')} disabled={!picture} onClick={choose} />
      <SegmentedControl<FogPictureFit['mode']>
        value={fit.mode}
        options={[{ value: 'stretch', label: t('fog.pictureStretch') }, { value: 'tile', label: t('fog.pictureTile') }]}
        ariaLabel={t('fog.pictureFit')}
        disabled={!picture}
        onChange={(mode) => refit(mode === 'tile' ? TILED : STRETCHED)}
      />
      <DropdownSliderRow
        label={t('fog.tileSize')}
        value={percent(fit.mode === 'tile' ? fit.scale : 1)}
        min={percent(FOG_TILE_SCALES.min)}
        max={percent(FOG_TILE_SCALES.max)}
        step={10}
        unit="%"
        disabled={!picture || fit.mode !== 'tile'}
        onChange={(next) => refit({ mode: 'tile', scale: next / 100 })}
      />
    </div>
  )
}
