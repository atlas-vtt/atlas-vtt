import React from "react"
import { useStore } from "zustand"
import { Snowflake } from "lucide-react"
import { isWindowFrozen, toggleWindowFreeze } from "../../../services/tableControls"
import { playerWindowStore } from "../../../stores/playerWindowStore"
import { ToolButton } from "../primitives/ToolButton"
import { t } from "../../../i18n"

/**
 * Freezes the player window on the part of the map it shows while play goes on, or lets it follow the
 * GM again. While it is frozen the bar says so in a word beside the button, for the GM's own view moves
 * on and shows nothing of it. TrueScale freezes with the pin on its frame; the button then stays, greyed out.
 */
export function FreezeButton({ trueScale }: { trueScale: boolean }): React.ReactElement {
  // Read for their changes: what counts as frozen is `isWindowFrozen`
  useStore(playerWindowStore, (s) => s.isFrozen)
  useStore(playerWindowStore, (s) => s.frozenByPause)
  const frozen = isWindowFrozen() && !trueScale
  return (
    <>
      <ToolButton
        icon={Snowflake}
        label={trueScale ? t("playerBar.freezeTrueScale") : frozen ? t("playerBar.releaseWindow") : t("playerBar.holdWindow")}
        {...(!frozen && !trueScale && { subtitle: t("playerBar.holdWindowHint") })}
        isActive={frozen}
        disabled={trueScale}
        onClick={toggleWindowFreeze}
        tooltipSide="bottom"
      />
      {frozen && <span className="atlas-player-window-bar__state" role="status">{t("playerBar.windowFrozen")}</span>}
    </>
  )
}
