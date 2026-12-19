import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { t } from '../../i18n';
import { Button } from '../common/primitives';
import { usePanel } from '../panel/PanelContext';

/** Back to the books: closes the book's panel and opens Atlas's asset manager on its Books tab. */
export function LibraryButton(): React.JSX.Element {
  const { showLibrary } = usePanel();
  return (
    <Button type="button" variant="ghost" size="sm" className="asi-library-back" onClick={showLibrary}>
      <ChevronLeft aria-hidden />{t('library.back')}
    </Button>
  );
}
