// @vitest-environment jsdom
import React, { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { usePrefersReducedMotion } from '../../src/ui/common/usePrefersReducedMotion';
import { render } from './render';
import { MotionGlobalConfig } from 'framer-motion';
import { atlasView, layersOver, page, settle, workspaceOf } from './panelHarness';

/** The window's reduced-motion setting, which the test switches as the system's would. */
function reducedMotionSetting(): { switchTo: (reduced: boolean) => void } {
  const listeners = new Set<() => void>();
  let matches = false;
  vi.stubGlobal('matchMedia', (media: string) => ({
    get matches() { return media === '(prefers-reduced-motion: reduce)' && matches; },
    media,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    // framer-motion reads the setting once through the old calls.
    addListener: () => undefined,
    removeListener: () => undefined,
  }));
  return { switchTo: (reduced) => act(() => { matches = reduced; for (const listener of [...listeners]) listener(); }) };
}

afterEach(() => vi.unstubAllGlobals());

it('follows the reduced-motion setting while a panel stays mounted, as a stashed panel does', () => {
  const setting = reducedMotionSetting();
  const Shown = (): React.JSX.Element => React.createElement('p', null, usePrefersReducedMotion() ? 'reduced' : 'moving');
  const view = render(React.createElement(Shown));
  expect(view.container.textContent).toBe('moving');
  setting.switchTo(true);
  expect(view.container.textContent).toBe('reduced');
  setting.switchTo(false);
  expect(view.container.textContent).toBe('moving');
  view.unmount();
});

it('lets a book\'s panel only fade into the stash once reduced motion is asked for while it is shown', async () => {
  const setting = reducedMotionSetting();
  MotionGlobalConfig.skipAnimations = true;
  try {
    const { app } = workspaceOf('floating');
    const { stand, host } = await atlasView();
    const shown = page();
    await act(() => layersOver(app, stand).open(shown.panel));
    await settle();
    setting.switchTo(true);
    act(() => shown.handle()!.stash());
    await settle();
    // Moving, it would sink and shrink as it fades (`translateY(8px)`).
    expect(host.querySelector<HTMLElement>('.asi-panel')?.style.transform).toBe('translateY(0px) scale(1)');
  } finally {
    MotionGlobalConfig.skipAnimations = false;
    document.body.replaceChildren();
  }
});

it('lets the stash only fade in where reduced motion is asked for', async () => {
  const setting = reducedMotionSetting();
  setting.switchTo(true);
  const { app } = workspaceOf('floating');
  const { stand, host } = await atlasView();
  const shown = page();
  await act(() => layersOver(app, stand).open(shown.panel));
  act(() => shown.handle()!.stash());
  // Moving, it would grow in from `scale(0.9)`; this is its first frame.
  expect(host.querySelector<HTMLElement>('.asi-stash')?.style.transform).toBe('none');
  document.body.replaceChildren();
});
