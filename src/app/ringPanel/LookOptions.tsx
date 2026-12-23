import React, { useEffect, useRef } from 'react';
import { ImagePlus } from 'lucide-react';
import { SegmentedControl } from '../packages/components/primitives/SegmentedControl';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import type { LookBackground } from '../tokenLooks/lookTypes';
import { t } from '../i18n';
import { BACKGROUND_GRADIENTS, MIXED, RING_COLOURS, type PanelChange, type Shared } from './ringPanelModel';

/** A colour input drawn as a swatch; it tells its colour once, when the picker closes (`change`), not at every step. */
function ColourPick({ value, label, active, onPick }: { value: string; label: string; active: boolean; onPick: (colour: string) => void }): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    const element = input.current;
    if (!element) return undefined;
    const changed = (): void => pick.current(element.value);
    element.addEventListener('change', changed);
    return () => element.removeEventListener('change', changed);
  }, []);
  return (
    <span className={`atlas-swatch atlas-swatch--custom atlas-look-swatch${active ? ' atlas-look-swatch--on' : ''}`} style={active ? { background: value } : undefined}>
      <LabelTooltip label={label}>
        <input ref={input} type="color" aria-label={label} defaultValue={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} />
      </LabelTooltip>
    </span>
  );
}

function Swatch({ label, on, fill, none = false, onClick }: { label: string; on: boolean; fill?: string; none?: boolean; onClick: () => void }): React.JSX.Element {
  return (
    <LabelTooltip label={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={on}
        className={`atlas-swatch atlas-look-swatch${none ? ' atlas-look-swatch--none' : ''}${on ? ' atlas-look-swatch--on' : ''}`}
        style={fill ? { background: fill } : undefined}
        onClick={onClick}
      />
    </LabelTooltip>
  );
}

function Row({ label, wide = false, children }: { label: string; wide?: boolean; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className={`atlas-ring-panel__option${wide ? ' atlas-ring-panel__option--wide' : ''}`}>
      <span className="atlas-ring-panel__option-label">{label}</span>
      <div className="atlas-ring-panel__option-control">{children}</div>
    </div>
  );
}

const COLOUR_NAMES = ['color.red', 'color.orange', 'color.yellow', 'color.green', 'color.blue', 'color.purple'] as const;

export function ColourRow({ value, onChange }: { value: Shared<string | null>; onChange: (change: PanelChange) => void }): React.JSX.Element {
  const custom = typeof value === 'string' && !RING_COLOURS.includes(value.toLowerCase());
  return (
    <Row label={t('ringPanel.colour')}>
      <Swatch label={t('color.default')} none on={value === null} onClick={() => onChange({ colour: null })} />
      {RING_COLOURS.map((colour, index) => (
        <Swatch key={colour} label={t(COLOUR_NAMES[index]!)} fill={colour} on={value === colour} onClick={() => onChange({ colour })} />
      ))}
      <ColourPick value={custom ? value : '#ffffff'} label={t('ringPanel.customColour')} active={custom} onPick={(colour) => onChange({ colour })} />
    </Row>
  );
}

const gradient = (colours: readonly [string, string]): string => `radial-gradient(circle at 40% 30%, ${colours[0]}, ${colours[1]})`;
const sameBackground = (a: LookBackground | null | undefined, b: LookBackground | null): boolean => JSON.stringify(a ?? null) === JSON.stringify(b);

interface BackgroundRowProps {
  value: Shared<LookBackground | null | undefined>;
  onChange: (change: PanelChange) => void;
  /** Asks for a picture (the vault's or the computer's) and gives its vault path. */
  onPicture: (anchor: HTMLElement) => void;
}

export function BackgroundRow({ value, onChange, onPicture }: BackgroundRowProps): React.JSX.Element {
  const current = value === MIXED ? undefined : value;
  const colour = current && 'colour' in current ? current.colour : null;
  const picture = current !== undefined && current !== null && 'picture' in current;
  return (
    <Row label={t('ringPanel.background')}>
      <Swatch label={t('ringPanel.none')} none on={value !== MIXED && (value === null || value === undefined)} onClick={() => onChange({ background: null })} />
      {BACKGROUND_GRADIENTS.map((entry) => (
        <Swatch
          key={entry.id}
          label={t(`ringPanel.gradient.${entry.id}` as 'ringPanel.gradient.dusk')}
          fill={gradient(entry.colours)}
          on={value !== MIXED && sameBackground(value, { gradient: entry.colours })}
          onClick={() => onChange({ background: { gradient: [...entry.colours] } })}
        />
      ))}
      <ColourPick value={colour ?? '#3a3a3a'} label={t('ringPanel.backgroundColour')} active={colour !== null} onPick={(next) => onChange({ background: { colour: next } })} />
      <LabelTooltip label={t('ringPanel.backgroundPicture')}>
        <button
          type="button"
          aria-label={t('ringPanel.backgroundPicture')}
          aria-pressed={picture}
          className={`atlas-swatch atlas-look-swatch atlas-look-swatch--picture${picture ? ' atlas-look-swatch--on' : ''}`}
          onClick={(event) => onPicture(event.currentTarget)}
        >
          <ImagePlus aria-hidden />
        </button>
      </LabelTooltip>
    </Row>
  );
}

type ArtChoice = 'inside' | 'top';

interface ArtRowProps {
  value: Shared<boolean>;
  onChange: (change: PanelChange) => void;
  /** The whole picture is there, so art can rise over the ring; without it "Over the top" asks for it again. */
  wholeArt: boolean;
  onWholeArtNeeded?: (() => void) | undefined;
}

export function ArtRow({ value, onChange, wholeArt, onWholeArtNeeded }: ArtRowProps): React.JSX.Element {
  const options = [
    { value: 'inside' as const, label: t('ringPanel.artInside') },
    {
      value: 'top' as const,
      label: t('ringPanel.artOver'),
      ...(!wholeArt && !onWholeArtNeeded && { disabled: true, hint: t('ringPanel.artOverNeedsPicture') }),
    },
  ];
  const choose = (choice: ArtChoice): void => {
    if (choice === 'top' && !wholeArt) onWholeArtNeeded?.();
    else onChange({ over: choice === 'top' });
  };
  return (
    <Row label={t('ringPanel.art')} wide>
      <SegmentedControl<ArtChoice | ''>
        ariaLabel={t('ringPanel.art')}
        value={value === MIXED ? '' : value ? 'top' : 'inside'}
        options={options}
        onChange={(choice) => { if (choice) choose(choice); }}
        roving
      />
    </Row>
  );
}
