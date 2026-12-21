import React, { useId } from 'react';
import { ChevronDown, Store } from 'lucide-react';
import type { Tab } from '../types';
import { getTabDisplayName } from '../types';
import { useShownTabs } from '../hooks/useBooksTab';
import { HeaderMenu } from './HeaderMenu';
import { LabelTooltip } from '../../primitives/tooltip';
import { modShortcut } from '../utils/modShortcut';
import { t } from '../../../../i18n';

export interface TabSwitcherProps {
  /** Null while the Armarium is shown: no tab is current, and a tab leads back to the library. */
  activeTab: Tab | null;
  onTabChange: (tab: Tab) => void;
  /** Shows the Armarium, the strip's last place, set apart from the library's tabs; without it the strip has none. */
  onShowArmarium?: (() => void) | undefined;
}

/**
 * The asset type tabs, and after them the Armarium, a place beside the library, as its icon alone (the folded menu names it). Wide headers show them side by side;
 * narrow ones show the current place as a menu button instead (the toolbar's `data-compact` steps pick one), so the
 * toolbar stays a single row.
 */
export function TabSwitcher({ activeTab, onTabChange, onShowArmarium }: TabSwitcherProps): React.JSX.Element {
  const labelId = useId();
  const tabs = useShownTabs();
  const armariumShown = activeTab === null;
  const activeName = activeTab ? getTabDisplayName(activeTab) : t('armarium.title');

  return (
    <>
      <nav className="atlas-asset-manager-tabs" aria-labelledby={labelId}>
        <span id={labelId} hidden>{t('am.tabs.assetType')}</span>
        {tabs.map((tab, index) => (
          <LabelTooltip key={tab} label={getTabDisplayName(tab)} shortcut={modShortcut(String(index + 1)).label} describe>
            <button
              type="button"
              className={`atlas-tab-button ${activeTab === tab ? 'atlas-active' : ''}`}
              onClick={() => onTabChange(tab)}
              aria-current={activeTab === tab ? 'page' : undefined}
              aria-keyshortcuts={modShortcut(String(index + 1)).aria}
            >
              <span className="atlas-tab-label">{getTabDisplayName(tab)}</span>
            </button>
          </LabelTooltip>
        ))}
        {onShowArmarium && (
          <>
            <span className="atlas-tab-divider" aria-hidden />
            <LabelTooltip label={t('armarium.page')} describe>
              <button
                type="button"
                className={`atlas-tab-button atlas-tab-button--icon ${armariumShown ? 'atlas-active' : ''}`}
                onClick={onShowArmarium}
                aria-label={t('armarium.title')}
                aria-current={armariumShown ? 'page' : undefined}
              >
                <Store />
              </button>
            </LabelTooltip>
          </>
        )}
      </nav>

      <HeaderMenu
        className="atlas-am-tab-menu"
        label={t('am.tabs.current', { name: activeName })}
        triggerClassName="atlas-am-tab-menu-trigger"
        align="center"
        triggerContent={
          <>
            <span className="atlas-tab-label">{activeName}</span>
            <ChevronDown className="atlas-am-tab-menu-chevron" />
          </>
        }
        items={[
          ...tabs.map((tab) => ({
            key: tab,
            label: getTabDisplayName(tab),
            checked: tab === activeTab,
            onSelect: () => onTabChange(tab),
          })),
          ...(onShowArmarium ? [{ key: 'armarium', label: t('armarium.title'), separated: true, checked: armariumShown, onSelect: onShowArmarium }] : []),
        ]}
      />
    </>
  );
}
