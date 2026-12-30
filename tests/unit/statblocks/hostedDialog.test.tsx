// @vitest-environment jsdom
import React, { useEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { removeHostedDialogs, showHostedDialog } from '../../../src/app/statblocks/editor/hostedDialog';

afterEach(() => {
  removeHostedDialogs();
  vi.restoreAllMocks();
});

const host = (): Element | null => document.querySelector('.test-dialog');

function Dialog({ fails }: { fails?: 'as it renders' | 'in an effect' }): React.JSX.Element {
  if (fails === 'as it renders') throw new Error('No dialog');
  useEffect(() => { if (fails) throw new Error('No dialog'); }, [fails]);
  return <p>Dialog</p>;
}

it('says once that its host went, also where it is taken away before it is drawn', () => {
  const gone = vi.fn();
  showHostedDialog(document, 'test-dialog', () => <Dialog key="dialog" />, gone);
  expect(host()?.childElementCount).toBe(0);
  removeHostedDialogs();
  removeHostedDialogs();
  expect(host()).toBeNull();
  expect(gone).toHaveBeenCalledTimes(1);
});

it.each(['as it renders', 'in an effect'] as const)('goes, and says so, where it fails %s', async (fails) => {
  const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const gone = vi.fn();
  showHostedDialog(document, 'test-dialog', () => <Dialog key="dialog" fails={fails} />, gone);
  await vi.waitFor(() => expect(gone).toHaveBeenCalledTimes(1));
  expect(host()).toBeNull();
  expect(reported).toHaveBeenCalledWith('[Atlas] A dialog failed and was closed:', expect.objectContaining({ message: 'No dialog' }));
});
