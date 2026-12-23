import React, { useEffect, useState } from 'react';
import { TooltipPortalContainer, TooltipProvider } from './primitives';

/** The element popovers of the importer render into. */
export const PortalContext = React.createContext<HTMLElement | null>(null);

/**
 * Tooltips and popovers of the importer open in the document of its tab (a popout's included), in
 * an element carrying the importer's scope, so its stylesheet reaches them and Atlas's does not.
 */
export function PortalRoot({ host, children }: { host: HTMLElement; children: React.ReactNode }): React.JSX.Element {
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const element = host.ownerDocument.body.createDiv({ cls: 'asi-importer asi-portal' });
    setPortal(element);
    return () => element.remove();
  }, [host]);
  return (
    <PortalContext.Provider value={portal}>
      <TooltipPortalContainer.Provider value={portal}>
        <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
      </TooltipPortalContainer.Provider>
    </PortalContext.Provider>
  );
}

