// @vitest-environment jsdom
import { Setting } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsService } from '@/app/services/SettingsService';
import { soundSettingsSection } from '@/app/settings/soundSettingsSection';
import { MUSIC_COLLECTIONS } from '@/app/soundLibrary/musicPackCatalogue';
import { directorRig } from '../../helpers/soundDirectorRig';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('the music credits in Settings → Sound', () => {
  it('gives every composer a row that copies the composer\'s own credit line and opens the composer\'s site', () => {
    const rig = directorRig([]);
    const { rows } = soundSettingsSection({ getSoundSettings: () => rig.settings } as Pick<SettingsService, 'getSoundSettings'> as SettingsService, rig.director);
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);

    const credits = rows.filter((row) => row.name.startsWith('Music by '));
    expect(credits.map((row) => row.name)).toEqual(['Music by Vindsvept', 'Music by Scott Buckley']);
    for (const [index, { credit }] of MUSIC_COLLECTIONS.entries()) {
      const setting = new Setting(document.body);
      credits[index]?.render(setting);
      const [copy, visit] = [...setting.controlEl.querySelectorAll('button')];
      copy?.click();
      expect(writeText).toHaveBeenLastCalledWith(credit.videoCredit);
      visit?.click();
      expect(open).toHaveBeenLastCalledWith(credit.url);
    }
    expect(writeText.mock.calls.map(([line]) => line)).toEqual([
      'Music by Vindsvept – released under CC-BY 4.0. www.youtube.com/Vindsvept',
      'Music by Scott Buckley – released under CC-BY 4.0. www.scottbuckley.com.au',
    ]);
    expect([...document.body.querySelectorAll('button')].map((button) => button.textContent).filter((text) => text?.startsWith('Visit'))).toEqual(['Visit vindsvept.se', 'Visit scottbuckley.com.au']);
    rig.director.destroy();
  });
});
