import React, { useEffect, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { AssetManagerTab } from '../../../../api/apiTypes';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';
import { t } from '../../../../i18n';
import { PaneMessage } from './PaneMessage';

/** Runs another plugin's code so that its failure stays its own; null when it threw. */
function runSafely<T>(run: () => T): T | null {
  try {
    return run();
  } catch (error) {
    console.error('[Atlas] A tab another plugin added to the asset manager failed', error);
    return null;
  }
}

/**
 * The content area while a plugin's tab shows: the plugin draws into its host from mounting to unmounting, so it
 * mounts when the tab shows and is torn down when the tab hides, goes, or the window closes. A mount that throws
 * leaves the tab saying so, and the window goes on working.
 */
export function PluginTabHost({ tab, onClose }: { tab: AssetManagerTab; onClose: () => void }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const close = useStableCallback(onClose);

  useEffect(() => {
    const host = ref.current;
    if (!host) return undefined;
    const teardown = runSafely(() => tab.mount(host, Object.freeze({ close })));
    setFailed(teardown === null);
    if (teardown === null) host.empty();
    return () => {
      if (teardown) runSafely(teardown);
      host.empty();
    };
  }, [tab, close]);

  return (
    <div className="atlas-asset-manager-plugin-tab">
      <div ref={ref} className="atlas-asset-manager-plugin-tab__host" hidden={failed} />
      {failed && (
        <div className="atlas-empty-state" role="alert">
          <PaneMessage icon={TriangleAlert} title={t('am.pluginTab.failed', { name: tab.label })} />
        </div>
      )}
    </div>
  );
}
