import React from 'react';
import { Globe } from 'lucide-react';
import { t } from '../../i18n';
import { Button } from '../../packages/components/primitives/button';
import { ToggleLabel } from '../../packages/components/primitives/Toggle';
import { LabelTooltip, TooltipProvider } from '../../packages/components/primitives/tooltip';
import { ATLAS_DISCORD_URL, ATLAS_GITHUB_URL, ATLAS_ONLINE_URL, ATLAS_PATREON_URL, ATLAS_WEBSITE_URL } from '../../support/communityLinks';
import { DiscordIcon } from '../../changelog/DiscordIcon';
import { GitHubIcon } from '../../changelog/GitHubIcon';
import { PatreonIcon } from '../../changelog/PatreonIcon';
import atlasIconUrl from '../../assets/brand/atlas-icon.webp';

interface Props {
  showAfterUpdates: boolean;
  onShowAfterUpdates: (shown: boolean) => void;
  onClose: () => void;
}

const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** Across the whole window: where Atlas lives (Discord and Atlas Online by name, the rest as icons), the switch, Close. */
export function UpdatesFooter({ showAfterUpdates, onShowAfterUpdates, onClose }: Props): React.JSX.Element {
  const icons = [
    { href: ATLAS_WEBSITE_URL, label: t('changelog.website'), icon: <Globe aria-hidden="true" /> },
    { href: ATLAS_PATREON_URL, label: t('changelog.patreon'), icon: <PatreonIcon /> },
    { href: ATLAS_GITHUB_URL, label: 'GitHub', icon: <GitHubIcon /> },
  ];
  return <footer className="atlas-updates__footer">
    <nav className="atlas-updates__links" aria-label={t('changelog.links')}>
      <a className="atlas-updates__named-link atlas-updates__named-link--discord" href={ATLAS_DISCORD_URL} {...external}>
        <DiscordIcon />{t('changelog.discord')}
      </a>
      <a className="atlas-updates__named-link" href={ATLAS_ONLINE_URL} {...external}>
        <img src={atlasIconUrl} alt="" draggable={false} />{t('changelog.online')}
      </a>
      <TooltipProvider delayDuration={300} skipDelayDuration={600}>
        <span className="atlas-updates__icon-links">
          {icons.map((link) => <LabelTooltip key={link.href} label={link.label}>
            <a className="atlas-updates__icon-link" href={link.href} aria-label={link.label} {...external}>{link.icon}</a>
          </LabelTooltip>)}
        </span>
      </TooltipProvider>
    </nav>
    <span className="atlas-updates__footer-end">
      <ToggleLabel label={t('settings.updates.showAfterUpdates')} value={showAfterUpdates} onChange={() => onShowAfterUpdates(!showAfterUpdates)} />
      <Button variant="outline" onClick={onClose}>{t('common.close')}</Button>
    </span>
  </footer>;
}
