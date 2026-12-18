import React from 'react';
import { Book, Map as MapIcon } from 'lucide-react';
import { CollectionGlyph } from './collectionGlyph';
import { TokenIcon } from '../../../../react/components/TokenIcon';
import type { TagGroup } from '../../../../services/tagGroups';
import { t } from '../../../../i18n';

export type TagManagerTab = TagGroup | 'collections';

const TABS: readonly { id: TagManagerTab; label: string; icon: React.ReactElement }[] = [
  { id: 'maps', label: t('am.manage.mapTags'), icon: <MapIcon /> },
  { id: 'tokens', label: t('am.manage.characterTags'), icon: <TokenIcon /> },
  { id: 'books', label: t('am.manage.bookTags'), icon: <Book /> },
  { id: 'collections', label: t('am.manage.collections'), icon: <CollectionGlyph /> },
];

interface TagManagerTabsProps {
  activeTab: TagManagerTab;
  onSelect: (tab: TagManagerTab) => void;
  /** Book tags show only while a book provider is registered, as the Books tab does. */
  withBooks: boolean;
}

/** Map, token and book tags and collections: the lists Manage Tags & Collections edits. */
export function TagManagerTabs({ activeTab, onSelect, withBooks }: TagManagerTabsProps): React.JSX.Element {
  return (
    <div className="atlas-tag-manager-tabs">
      <div className="atlas-tab-switcher" role="tablist">
        {TABS.filter((tab) => withBooks || tab.id !== 'books').map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`atlas-tab-button ${activeTab === tab.id ? 'atlas-active' : ''}`}
            onClick={() => onSelect(tab.id)}
          >
            {tab.icon}
            <span className="atlas-tab-button__label">{tab.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
