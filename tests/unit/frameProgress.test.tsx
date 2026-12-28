// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useProgressOf, type FrameProgress } from '../../src/app/packages/components/primitives/frameProgress';
import { useProgressSource } from '../../src/app/packages/components/primitives/useFrameProgress';

const frame = (): Promise<void> => act(async () => { await new Promise((resolve) => window.requestAnimationFrame(resolve)); });

describe('progress of long work', () => {
  afterEach(cleanup);

  it('renders only the component that shows it, once a frame, and stops when cleared', async () => {
    const rendered = { owner: 0, line: 0 };
    let source: FrameProgress | null = null;
    const Line = ({ progress }: { progress: FrameProgress }): React.JSX.Element => {
      rendered.line++;
      const steps = useProgressOf(progress);
      return <output>{steps ? `${steps.done}/${steps.total}` : 'idle'}</output>;
    };
    const Owner = (): React.JSX.Element => {
      rendered.owner++;
      source = useProgressSource();
      return <Line progress={source} />;
    };
    render(<Owner />);
    const progress = source as unknown as FrameProgress;

    for (let done = 1; done <= 50; done++) progress.report(done, 57);
    await frame();
    expect(screen.getByRole('status').textContent).toBe('50/57');
    expect(rendered).toEqual({ owner: 1, line: 2 });

    progress.report(57, 57);
    act(() => progress.clear());
    await frame();
    expect(screen.getByRole('status').textContent).toBe('idle');
    expect(rendered.owner).toBe(1);
  });
});
