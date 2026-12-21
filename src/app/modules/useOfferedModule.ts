import { useSyncExternalStore } from 'react';
import type { Tab } from '../packages/components/asset-manager/types';
import { moduleOfTab, type OptionalModule } from './optionalModules';

const followNothing = (): (() => void) => () => undefined;
const nothing = (): null => null;

/** The module whose offer stands in `tab` in place of its content: the tab's module while it does not serve Atlas, followed. */
export function useOfferedModule(tab: Tab): OptionalModule | null {
  const module = moduleOfTab(tab);
  const served = useSyncExternalStore(module?.served.subscribe ?? followNothing, module?.served.get ?? nothing);
  return served === null ? module ?? null : null;
}
