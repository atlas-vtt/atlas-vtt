import React, { useId } from 'react';
import type { App } from 'obsidian';
import { Folder, FolderPlus, X } from 'lucide-react';
import type { Campaign } from '../../../campaigns/campaignTypes';
import type { CampaignService } from '../../../campaigns/CampaignService';
import { MAX_PLAYER_FOLDERS, offeredPlayerFolders, withPlayerFolder } from '../../../campaigns/playerFolders';
import { t } from '../../../i18n';
import { Button } from '../../../packages/components/primitives/button';
import { pickFolder } from '../../../soundLibrary/SoundFolderPicker';

interface CampaignPlayerFoldersProps {
  app: App;
  campaign: Campaign;
  service: CampaignService;
  disabled: boolean;
}

/** The folders whose notes the campaign's players may open online, each with its way out of the list, and the way to add one. */
export function CampaignPlayerFolders({ app, campaign, service, disabled }: CampaignPlayerFoldersProps): React.JSX.Element {
  const headingId = useId();
  const folders = campaign.playerFolders ?? [];

  const add = (): void => {
    const choices = offeredPlayerFolders(app.vault.getAllFolders(false).map((folder) => folder.path), folders);
    pickFolder(app, choices.map((path) => ({ path, label: path })), t('campaign.playerNotesPick'), (path) => {
      // The list may have changed while the picker was open
      service.update(campaign.id, { playerFolders: withPlayerFolder(service.get(campaign.id)?.playerFolders ?? [], path) });
    });
  };

  return (
    <section className="campaign-player-folders" aria-labelledby={headingId}>
      <div className="campaign-player-folders__heading">
        <h2 id={headingId} className="panel-heading">{t('campaign.playerNotes')}</h2>
        <Button variant="ghost" className="campaign-player-folders__add" disabled={disabled || folders.length >= MAX_PLAYER_FOLDERS} onClick={add}>
          <FolderPlus aria-hidden="true" />
          <span>{t('campaign.playerNotesAdd')}</span>
        </Button>
      </div>
      <div className="dashboard-panel campaign-player-folders__panel">
        {folders.length === 0 && <div className="campaigns-empty">{t('campaign.playerNotesNone')}</div>}
        {folders.length > 0 && (
          <ul className="campaign-player-folders__list">
            {folders.map((folder) => (
              <li key={folder} className="campaign-player-folders__folder">
                <Folder aria-hidden="true" />
                <span className="campaign-player-folders__path">{folder}</span>
                {app.vault.getFolderByPath(folder) === null && <span className="campaign-player-folders__missing">{t('campaign.playerNotesMissing')}</span>}
                <Button
                  variant="ghost"
                  className="campaign-player-folders__remove"
                  aria-label={t('campaign.playerNotesRemove', { folder })}
                  disabled={disabled}
                  onClick={() => service.update(campaign.id, { playerFolders: folders.filter((held) => held !== folder) })}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="campaign-player-folders__hint">{t('campaign.playerNotesHint')}</p>
    </section>
  );
}
