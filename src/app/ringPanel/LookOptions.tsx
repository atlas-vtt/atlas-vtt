import React, { useEffect, useRef } from 'react';
import { ImagePlus, Sparkles } from 'lucide-react';
import { SegmentedControl } from '../packages/components/primitives/SegmentedControl';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import type { LookBackground, Vellum } from '../tokenLooks/lookTypes';
import { vellumOf } from '../tokenLooks/lookVellum';
import { vellumSwatch } from './vellum/vellumSwatches';
import { t } from '../i18n';
import { MIXED, RING_COLOURS, VELLUM_HUES, type PanelChange, type Shared } from './ringPanelModel';

/** A colour input drawn as a swatch; it tells its colour once, when the picker closes (`change`), not at every step. */
function ColourPick({ value, label, active, onPick, fill, disabled = false }: { value: string; label: string; active: boolean; onPick: (colour: string) => void; fill?: string; disabled?: boolean }): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef(onPick);
  pick.current = disabled ? () => undefined : onPick;
  useEffect(() => {
    const element = input.current;
    if (!element) return undefined;
    const changed = (): void => pick.current(element.value);
    element.addEventListener('change', changed);
    return () => element.removeEventListener('change', changed);
  }, []);
  // Not `disabled`: a disabled input takes no focus and shows no tooltip, and the tooltip says why it cannot be chosen.
  const refuse = (event: React.SyntheticEvent): void => { if (disabled) event.preventDefault(); };
  return (
    <span className={`atlas-swatch atlas-swatch--custom atlas-look-swatch${active ? ' atlas-look-swatch--on' : ''}${disabled ? ' atlas-look-swatch--off' : ''}`} style={active ? { background: fill ?? value } : undefined}>
      <LabelTooltip label={label}>
        <input
          ref={input}
          type="color"
          aria-label={label}
          aria-disabled={disabled}
          defaultValue={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'}
          onClick={refuse}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') refuse(event); }}
        />
      </LabelTooltip>
    </span>
  );
}

interface SwatchProps {
  label: string;
  on: boolean;
  fill?: string;
  none?: boolean;
  /** Said in place of `label` where the swatch cannot be chosen. */
  disabled?: string | null;
  className?: string;
  children?: React.ReactNode;
  onClick: () => void;
}

function Swatch({ label, on, fill, none = false, disabled = null, className = '', children, onClick }: SwatchProps): React.JSX.Element {
  return (
    <LabelTooltip label={disabled ?? label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={on}
        aria-disabled={disabled !== null}
        className={`atlas-swatch atlas-look-swatch${none ? ' atlas-look-swatch--none' : ''}${on ? ' atlas-look-swatch--on' : ''}${disabled !== null ? ' atlas-look-swatch--off' : ''} ${className}`}
        style={fill ? { background: fill } : undefined}
        onClick={disabled === null ? onClick : undefined}
      >
        {children}
      </button>
    </LabelTooltip>
  );
}

/** A swatch's fill of vellum in `vellum`'s colour. */
function vellumFill(vellum: Vellum): string {
  const swatch = vellumSwatch(vellum);
  return swatch ? `center / cover no-repeat url("${swatch}")` : vellum === true ? '#f6efe0' : vellum;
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

interface BackgroundRowProps {
  value: Shared<LookBackground | null | undefined>;
  onChange: (change: PanelChange) => void;
  /** Asks for a picture (the vault's or the computer's) and gives its vault path. */
  onPicture: (anchor: HTMLElement) => void;
  /** Why no token here can show vellum (a painting fills its square); null where one can. */
  noVellum?: string | null;
}

const isHue = (vellum: Vellum | null): boolean => typeof vellum === 'string' && VELLUM_HUES.some(({ colour }) => colour === vellum.toLowerCase());

export function BackgroundRow({ value, onChange, onPicture, noVellum = null }: BackgroundRowProps): React.JSX.Element {
  const current = value === MIXED ? undefined : value;
  const vellum = vellumOf(current);
  const picture = current !== undefined && current !== null && 'picture' in current && vellum === null;
  const own = typeof vellum === 'string' && !isHue(vellum) ? vellum : null;
  return (
    <Row label={t('ringPanel.background')}>
      <Swatch label={t('ringPanel.none')} none on={value !== MIXED && (value === null || value === undefined)} onClick={() => onChange({ background: null })} />
      <Swatch label={t('ringPanel.vellum')} className="atlas-look-swatch--vellum" fill={vellumFill(true)} on={vellum === true} disabled={noVellum} onClick={() => onChange({ vellum: true })}>
        <Sparkles aria-hidden />
      </Swatch>
      {VELLUM_HUES.map((entry) => (
        <Swatch
          key={entry.id}
          label={t(`ringPanel.vellumHue.${entry.id}`)}
          fill={vellumFill(entry.colour)}
          on={typeof vellum === 'string' && vellum.toLowerCase() === entry.colour}
          disabled={noVellum}
          onClick={() => onChange({ vellum: entry.colour })}
        />
      ))}
      <ColourPick
        value={own ?? '#a08060'}
        label={noVellum ?? t('ringPanel.vellumColour')}
        active={own !== null}
        {...(own !== null && { fill: vellumFill(own) })}
        disabled={noVellum !== null}
        onPick={(next) => onChange({ vellum: next.toLowerCase() })}
      />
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
