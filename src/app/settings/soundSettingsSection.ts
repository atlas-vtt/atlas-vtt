import { t } from '../i18n';
import type { LocalLevels } from '../sound/engine/mixerGraph';
import { listOutputDevices, type OutputDeviceChoice } from '../sound/engine/outputDevice';
import type { SettingsService } from '../services/SettingsService';
import { CHANNEL_DB_RANGE, MAX_CROSSFADE_SECONDS, MAX_FADE_SECONDS } from '../services/soundSettings';
import type { SoundDirector } from '../soundDirector/SoundDirector';
import { MUSIC_COLLECTIONS, type MusicCollection } from '../soundLibrary/musicPackCatalogue';
import { addSettingButton } from '../ui/atlasButton';
import { showNotice } from '../ui/notice';
import type { AtlasSettingRow, AtlasSettingSection } from './settingSections';

const DEFAULT_OUTPUT = 'default';

/**
 * One of this device's levels. The Sound page's Master fader and a Stream Deck move the same level, so the slider
 * follows the director while it shows. Obsidian's `setValue` reports itself as a change, which must not be written back.
 */
function levelRow(director: SoundDirector, name: string, key: keyof LocalLevels): AtlasSettingRow {
  return {
    name,
    desc: t('audio.settings.levelHint'),
    aliases: ['sound', 'music', 'ambience', 'volume', 'level'],
    render: (setting) => {
      let shown = director.snapshot().levels[key];
      let following = false;
      let follow = (): void => undefined;
      setting.addSlider((slider) => {
        slider
          .setLimits(CHANNEL_DB_RANGE.min, CHANNEL_DB_RANGE.max, 1)
          .setValue(shown)
          .onChange((value) => {
            if (following) return;
            shown = value;
            director.setChannelLevels({ [key]: value }, true);
          });
        follow = () => {
          const db = director.snapshot().levels[key];
          if (db === shown) return;
          shown = db;
          following = true;
          slider.setValue(db);
          following = false;
        };
      });
      return director.subscribe(() => follow());
    },
  };
}

function outputLabel(device: OutputDeviceChoice, index: number): string {
  return device.label || t('audio.outputNumbered', { n: index + 1 });
}

/** The list that was asked to open when its names were not here yet; where a browser refuses, the next click opens it. */
function openPicker(select: HTMLSelectElement): void {
  try {
    select.showPicker();
  } catch (error) {
    console.debug('[Atlas] The list of outputs opens on the next click', error);
  }
}

function outputRow(director: SoundDirector): AtlasSettingRow {
  return {
    name: t('audio.output'),
    desc: t('audio.outputHint'),
    aliases: ['sound', 'speaker', 'headphones', 'device', 'output'],
    render: (setting) => {
      setting.addDropdown((dropdown) => {
        const stored = director.snapshot().output;
        dropdown.addOption(DEFAULT_OUTPUT, t('audio.outputDefault'));
        if (stored) dropdown.addOption(stored.id, stored.label || t('audio.outputUnnamed'));
        dropdown.setValue(stored?.id ?? DEFAULT_OUTPUT);
        let devices: OutputDeviceChoice[] = [];
        let read = false;
        // Chromium names outputs only after a microphone permission, so the list is asked for when it is opened, and opens once it is here.
        dropdown.selectEl.addEventListener('mousedown', (event) => {
          if (read) return;
          read = true;
          event.preventDefault();
          void listOutputDevices().then((found) => {
            devices = found;
            found.forEach((device, index) => {
              dropdown.addOption(device.id, outputLabel(device, index));
            });
            dropdown.setValue(director.snapshot().output?.id ?? DEFAULT_OUTPUT);
            openPicker(dropdown.selectEl);
          });
        });
        dropdown.onChange((id) => {
          if (id === DEFAULT_OUTPUT) {
            director.setOutput(null);
            return;
          }
          const index = devices.findIndex((device) => device.id === id);
          const device = devices[index];
          director.setOutput({ id, label: device ? outputLabel(device, index) : (stored?.label ?? '') });
        });
      });
    },
  };
}

/** The credit a composer's music packs ask for, and the way to the composer's site. */
function creditRow({ credit }: MusicCollection): AtlasSettingRow {
  const site = new URL(credit.url).host.replace(/^www\./, '');
  return {
    name: t('audio.settings.musicCredit', { name: credit.name }),
    desc: t('audio.settings.musicCreditHint', { name: credit.name }),
    aliases: ['sound', 'music', 'credits', 'licence', 'license', credit.name.toLowerCase()],
    render: (setting) => {
      addSettingButton(setting, {
        text: t('audio.settings.musicCreditCopy'),
        onClick: () => {
          navigator.clipboard.writeText(credit.videoCredit).then(
            () => showNotice(t('audio.settings.musicCreditCopied')),
            (error: unknown) => console.error('[Atlas] Could not copy the music credit', error),
          );
        },
      });
      addSettingButton(setting, { text: t('audio.settings.musicCreditOpen', { site }), onClick: () => { window.open(credit.url); } });
    },
  };
}

/** Levels, fades and following scenes. Shown only while sound is switched on. */
export function soundSettingsSection(settings: SettingsService, director: SoundDirector): AtlasSettingSection {
  return {
    heading: t('audio.settings.heading'),
    rows: [
      {
        name: t('audio.settings.follow'),
        desc: t('audio.settings.followHint'),
        aliases: ['sound', 'music', 'ambience', 'mood', 'scene', 'combat'],
        render: (setting) => {
          setting.addToggle((toggle) => toggle.setValue(settings.get('sound').followScenes).onChange((followScenes) => settings.set('sound', { followScenes })));
        },
      },
      {
        name: t('audio.settings.fade'),
        desc: t('audio.settings.fadeHint'),
        aliases: ['sound', 'music', 'ambience', 'crossfade'],
        render: (setting) => {
          setting.addSlider((slider) => slider
            .setLimits(0, MAX_FADE_SECONDS, 1)
            .setValue(settings.get('sound').fadeSeconds)
            .onChange((fadeSeconds) => settings.set('sound', { fadeSeconds })));
        },
      },
      {
        name: t('audio.settings.crossfade'),
        desc: t('audio.settings.crossfadeHint'),
        aliases: ['sound', 'music', 'crossfade', 'gapless', 'track'],
        render: (setting) => {
          setting.addSlider((slider) => slider
            .setLimits(0, MAX_CROSSFADE_SECONDS, 1)
            .setValue(settings.get('sound').crossfadeSeconds)
            .onChange((crossfadeSeconds) => settings.set('sound', { crossfadeSeconds })));
        },
      },
      levelRow(director, t('audio.music'), 'musicDb'),
      levelRow(director, t('audio.ambience'), 'ambienceDb'),
      levelRow(director, t('audio.master'), 'masterDb'),
      outputRow(director),
      ...MUSIC_COLLECTIONS.map(creditRow),
    ],
  };
}
