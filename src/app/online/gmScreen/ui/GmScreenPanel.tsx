import React, { useMemo, useRef, useState } from 'react';
import { motion, useIsPresent, type Variants } from 'framer-motion';
import { t } from '../../../i18n';
import { Button } from '../../../packages/components/primitives/button';
import { useAnchoredPopoverVariants } from '../../../packages/components/primitives/dialogMotion';
import { HOLDS_SCREEN_KEYS } from '../../../react/components/dm-screen/screenKeys';
import type { AccountApi } from '../../gm/account/AccountControl.ts';
import { mayStartSidekick } from '../../gm/account/accountView.ts';
import { AccountSignIn } from '../../gm/account/AccountSignIn';
import { signInActions, signInPrompt } from '../../gm/account/signInPrompt.ts';
import { useAccountView } from '../../gm/account/useAccountView.ts';
import { LINK_TAKEN_TEXT } from '../../gm/createdTable.ts';
import type { GmScreenSession, GmScreenView } from '../GmScreenSession.ts';
import { AllowPrompt } from './AllowPrompt';
import { useDeviceFold, type DeviceFoldState } from './deviceFold.ts';
import { DeviceList } from './DeviceList';
import { GmScreenQr } from './GmScreenQr';
import { LinkCopy } from './LinkCopy';
import { PanelActions } from './PanelActions';
import { escapeStack, PanelEscape } from './panelEscape.ts';
import { SidekickIcon } from './SidekickIcon';
import { useArmed } from './useArmed.ts';
import { useLightDismiss, type CloseReason } from './useLightDismiss.ts';

const NAME = t('gmScreen.name');

interface GmScreenPanelProps {
  readonly session: GmScreenSession;
  readonly view: GmScreenView;
  /** Online play's account: until it may start Sidekick, the shared sign-in stands where Start would. */
  readonly account: AccountApi;
  readonly onClose: (reason: CloseReason) => void;
}

/** A leaving panel takes no press: it goes as a press would find it gone. */
const leaving = (variants: Variants): Variants => ({ ...variants, exit: { ...(variants.exit as object), pointerEvents: 'none' } });

/**
 * While it is off: what Sidekick is, the shared sign-in until the account may start Sidekick, then Start (and why it did not start or ended).
 * A link the relay bound to another account never starts for this one, so New link stands in Start's place and starts on the new link;
 * it appears under a pointer that pressed Start, so it waits a moment before it takes a press.
 */
function StoppedBody({ session, view, account }: Omit<GmScreenPanelProps, 'onClose'>): React.JSX.Element {
  const accountView = useAccountView(account);
  const prompt = mayStartSidekick(accountView) ? null : signInPrompt(accountView, { intro: null, unreachable: null });
  const actions = useMemo(() => signInActions(account), [account]);
  const linkTaken = prompt === null && view.problem === LINK_TAKEN_TEXT;
  const armed = useArmed(String(linkTaken), true);
  const start = (): void => {
    if (!linkTaken) return void session.start();
    if (!armed) return;
    session.newLink();
    void session.start();
  };
  return (
    <>
      <div className="atlas-gm-screen-hero">
        <SidekickIcon className="atlas-gm-screen-hero__icon" />
        <p className="atlas-gm-screen-help atlas-gm-screen-hero__text">{t('gmScreen.intro', { name: NAME })}</p>
      </div>
      {prompt !== null && <AccountSignIn prompt={prompt} actions={actions} />}
      {prompt === null && view.problem !== null && <p className="atlas-sign-in__status atlas-online-tone--amber" role="status">{view.problem}</p>}
      {(prompt === null || prompt.startWaits) && (
        <Button type="button" className="atlas-gm-screen-start" disabled={prompt !== null || view.status === 'starting'} aria-disabled={(linkTaken && !armed) || undefined} onClick={start}>
          {view.status === 'starting' ? t('gmScreen.starting', { name: NAME }) : linkTaken ? t('gmScreen.newLink') : t('gmScreen.start', { name: NAME })}
        </Button>
      )}
    </>
  );
}

/**
 * What moves the devices' rows on screen, which a Remove's second press waits out: a device that asks (and how many
 * wait), the devices listed, the devices section folding or opening, and the line under the code.
 */
const layoutOf = (view: GmScreenView, fold: DeviceFoldState): string => `${view.knock?.id ?? ''} ${String(view.waiting > 1)} ${view.devices.length} ${String(fold.open)} ${view.status}`;

/** While it runs: the code to scan and the link to copy, the devices, New link and Stop. */
function RunningBody({ session, view, fold, locked }: { session: GmScreenSession; view: GmScreenView; fold: DeviceFoldState; locked: boolean }): React.JSX.Element {
  return (
    <>
      {view.link !== null && (
        <>
          <div className="atlas-gm-screen-code" data-status={view.status}>
            <GmScreenQr key={view.link} link={view.link} />
            <p className="atlas-gm-screen-caption">{view.status === 'online' ? t('gmScreen.scan') : t('gmScreen.connecting')}</p>
          </div>
          <LinkCopy key={view.link} link={view.link} />
        </>
      )}
      <DeviceList devices={view.devices} fold={fold} layout={layoutOf(view, fold)} remove={(id) => session.remove(id)} />
      <PanelActions devices={view.devices.length} locked={locked} newLink={() => session.newLink()} stop={() => session.stop()} />
    </>
  );
}

/**
 * Sidekick's panel on the DM screen, a light popover under its control: a press outside or Escape closes
 * it before anything else hears of it, so it has no cross, and no title either, since its control names it right
 * above. A device that asks to join comes first, whatever else it shows.
 */
export function GmScreenPanel({ session, view, account, onClose }: GmScreenPanelProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const escapes = useMemo(() => escapeStack(), []);
  // A device that asks to join opens the panel by itself, under wherever the pointer rests: its buttons wait a moment, once in
  // this opening, however often they come and go (Stop and Start) meanwhile.
  const [openedForKnock] = useState(view.knock !== null);
  const settled = useArmed('opened', !openedForKnock);
  const fold = useDeviceFold();
  const variants = leaving(useAnchoredPopoverVariants());
  useLightDismiss(root, useIsPresent(), () => escapes.undo(), onClose);
  const running = view.status === 'connecting' || view.status === 'online';
  return (
    <PanelEscape.Provider value={escapes}>
      <motion.div ref={root} className="atlas-gm-screen-panel" role="dialog" aria-label={NAME} {...HOLDS_SCREEN_KEYS} variants={variants} initial="hidden" animate="visible" exit="exit">
        <div className="atlas-gm-screen-panel__body">
          {view.knock !== null && <AllowPrompt knock={view.knock} waiting={view.waiting} allow={(id) => session.allow(id)} refuse={(id) => session.refuse(id)} />}
          {running ? <RunningBody session={session} view={view} fold={fold} locked={!settled} /> : <StoppedBody session={session} view={view} account={account} />}
          {!running && view.devices.length > 0 && <DeviceList devices={view.devices} fold={fold} layout={layoutOf(view, fold)} remove={(id) => session.remove(id)} />}
        </div>
      </motion.div>
    </PanelEscape.Provider>
  );
}
