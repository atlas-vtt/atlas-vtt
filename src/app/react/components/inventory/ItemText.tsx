import React from 'react';
import type { BookItem } from '../../../online/protocol/index';
import { LootInlineText } from '../loot/LootInlineText';
import { t } from '../../../i18n';

/** What an item says beyond its row: its text and its properties, as players read them. */
export function ItemText({ item }: { readonly item: BookItem }): React.JSX.Element {
  if (item.description === null && item.properties.length === 0) return <p className="atlas-inventory-text__none">{t('inventory.noText')}</p>;
  return (
    <>
      {item.description !== null && <p className="atlas-inventory-text__description"><LootInlineText text={item.description} /></p>}
      {item.properties.length > 0 && (
        <dl className="atlas-inventory-text__properties">
          {item.properties.map(({ label, value }, index) => (
            <div key={`${label}-${index}`}>
              <dt>{label}</dt>
              <dd><LootInlineText text={value} /></dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}
