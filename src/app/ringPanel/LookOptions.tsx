import React, { useEffect, useId, useRef } from 'react';
import { ImagePlus, Orbit, Sparkles } from 'lucide-react';
import { Button } from '../packages/components/primitives/button';
import { SegmentedControl } from '../packages/components/primitives/SegmentedControl';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import type { LookBackground, Vellum } from '../tokenLooks/lookTypes';
import { isVellumHue, VELLUM_HUES, vellumOf } from '../tokenLooks/lookVellum';
import { vellumSwatch } from './vellum/vellumSwatches';
import { t } from '../i18n';
import { MIXED, RING_COLOURS, type PanelChange, type Shared } from './ringPanelModel';

interface ColourPickProps {
  value: string;
  label: string;
  active: boolean;
  fill?: string;
  /** Why no colour can be picked, said in the tooltip; null where one can. */
  disabled: string | null;
  onPick: (colour: string) => void;
}

/** A colour input drawn as a swatch; it tells its colour once, when the picker closes (`change`), not at every step. */
function ColourPick({ value, label, active, onPick, fill, disabled }: ColourPickProps): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef(onPick);
  const off = disabled !== null;
  pick.current = off ? () => undefined : onPick;
  useEffect(() => {
    const element = input.current;
    if (!element) return undefined;
    const changed = (): void => pick.current(element.value);
    element.addEventListener('change', changed);
    return () => element.removeEventListener('change', changed);
  }, []);
  // Its own colour, not React's: a controlled input would tell every step of the picker. It follows the token it is shown for.
  const shown = /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
  useEffect(() => { if (input.current) input.current.value = shown; }, [shown]);
  // Not `disabled`: a disabled input takes no focus and shows no tooltip, and the tooltip says why it cannot be chosen.
  const refuse = (event: React.SyntheticEvent): void => { if (off) event.preventDefault(); };
  return (
    <span className={`atlas-swatch atlas-swatch--custom atlas-look-swatch${active ? ' atlas-look-swatch--on' : ''}${off ? ' atlas-look-swatch--off' : ''}`} style={active ? { background: fill ?? value } : undefined}>
      <LabelTooltip label={disabled ?? label} describe={off}>
        <input
          ref={input}
          type="color"
          aria-label={label}
          aria-disabled={off}
          defaultValue={shown}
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
    <LabelTooltip label={disabled ?? label} describe={disabled !== null}>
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

function Row({ label, wide = false, off = false, children }: { label: string; wide?: boolean; off?: boolean; children: React.ReactNode }): React.JSX.Element {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className={`atlas-ring-panel__option${wide ? ' atlas-ring-panel__option--wide' : ''}${off ? ' atlas-ring-panel__option--off' : ''}`}>
      <span id={labelId} className="atlas-ring-panel__option-label">{label}</span>
      <div className="atlas-ring-panel__option-control">{children}</div>
    </div>
  );
}

const COLOUR_NAMES = ['color.red', 'color.orange', 'color.yellow', 'color.green', 'color.blue', 'color.purple'] as const;

interface ColourRowProps {
  value: Shared<string | null>;
  onChange: (change: PanelChange) => void;
  /** Why no colour can be chosen; null where one can. The row keeps its place either way. */
  off?: string | null;
}

export function ColourRow({ value, onChange, off = null }: ColourRowProps): React.JSX.Element {
  const custom = typeof value === 'string' && !RING_COLOURS.includes(value.toLowerCase());
  return (
    <Row label={t('ringPanel.colour')} off={off !== null}>
      <Swatch label={t('color.default')} none on={value === null} disabled={off} onClick={() => onChange({ colour: null })} />
      {RING_COLOURS.map((colour, index) => (
        <Swatch key={colour} label={t(COLOUR_NAMES[index]!)} fill={colour} on={value === colour} disabled={off} onClick={() => onChange({ colour })} />
      ))}
      <ColourPick value={custom ? value : '#ffffff'} label={t('ringPanel.customColour')} active={custom} disabled={off} onPick={(colour) => onChange({ colour })} />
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
  /** Why no background can be chosen at all; null where one can. */
  off?: string | null;
}

export function BackgroundRow({ value, onChange, onPicture, noVellum: artTakesNone = null, off = null }: BackgroundRowProps): React.JSX.Element {
  const noVellum = off ?? artTakesNone;
  const current = value === MIXED ? undefined : value;
  const vellum = vellumOf(current);
  const picture = current !== undefined && current !== null && 'picture' in current && vellum === null;
  const own = typeof vellum === 'string' && !isVellumHue(vellum) ? vellum : null;
  return (
    <Row label={t('ringPanel.background')} off={off !== null}>
      <Swatch label={t('ringPanel.none')} none on={value !== MIXED && (value === null || value === undefined)} disabled={off} onClick={() => onChange({ background: null })} />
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
        label={t('ringPanel.customColour')}
        active={own !== null}
        {...(own !== null && { fill: vellumFill(own) })}
        disabled={noVellum}
        onPick={(next) => onChange({ vellum: next.toLowerCase() })}
      />
      <LabelTooltip label={off ?? t('ringPanel.backgroundPicture')} describe={off !== null}>
        <button
          type="button"
          aria-label={t('ringPanel.backgroundPicture')}
          aria-pressed={picture}
          aria-disabled={off !== null}
          className={`atlas-swatch atlas-look-swatch atlas-look-swatch--picture${picture ? ' atlas-look-swatch--on' : ''}${off !== null ? ' atlas-look-swatch--off' : ''}`}
          onClick={(event) => { if (off === null) onPicture(event.currentTarget); }}
        >
          <ImagePlus aria-hidden />
        </button>
      </LabelTooltip>
    </Row>
  );
}

type ArtChoice = 'inside' | 'over';

interface ArtRowProps {
  value: Shared<boolean>;
  onChange: (change: PanelChange) => void;
  /** The whole picture is there, so art can come over the ring; without it "Over the ring" asks for it again. */
  wholeArt: boolean;
  onWholeArtNeeded?: (() => void) | undefined;
  /** Why the art has no ring to lie in or rise over; null where it has one. The row keeps its place either way. */
  off?: string | null;
  /** Opens the choice of where the art comes over the ring; left out where a card's own handles choose it. */
  onAdjust?: (() => void) | undefined;
}

export function ArtRow({ value, onChange, wholeArt, onWholeArtNeeded, off = null, onAdjust }: ArtRowProps): React.JSX.Element {
  const overOff = off ?? (!wholeArt && !onWholeArtNeeded ? t('ringPanel.artOverNeedsPicture') : null);
  // Each option by itself, not the whole control: a disabled button shows no tooltip, and the tooltip says why.
  const options = [
    { value: 'inside' as const, label: t('ringPanel.artInside'), ...(off !== null && { disabled: true, hint: off }) },
    { value: 'over' as const, label: t('ringPanel.artOver'), ...(overOff !== null && { disabled: true, hint: overOff }) },
  ];
  const choose = (choice: ArtChoice): void => {
    if (choice === 'over' && !wholeArt) onWholeArtNeeded?.();
    else onChange({ over: choice === 'over' });
  };
  return (
    <Row label={t('ringPanel.art')} wide off={off !== null}>
      {onAdjust && (
        <LabelTooltip label={t('ringPanel.arcAdjust')}>
          <Button variant="ghost" size="icon" className="atlas-ring-panel__adjust" aria-label={t('ringPanel.arcAdjust')} disabled={off !== null || value !== true} onClick={onAdjust}>
            <Orbit />
          </Button>
        </LabelTooltip>
      )}
      <SegmentedControl<ArtChoice | ''>
        ariaLabel={t('ringPanel.art')}
        value={value === MIXED ? '' : value ? 'over' : 'inside'}
        options={options}
        onChange={(choice) => { if (choice) choose(choice); }}
        roving
      />
    </Row>
  );
}

type DepthChoice = 'flat' | 'raised';

interface DepthRowProps {
  value: Shared<boolean>;
  onChange: (change: PanelChange) => void;
  /** Why there is no token to choose for; null where there is one. The row keeps its place either way. */
  off: string | null;
}

/** Whether the token lies flat or its art stands out of its ring as the view moves. */
export function DepthRow({ value, onChange, off }: DepthRowProps): React.JSX.Element {
  const why = off !== null && { disabled: true, hint: off };
  return (
    <Row label={t('ringPanel.depth')} wide off={off !== null}>
      <SegmentedControl<DepthChoice | ''>
        ariaLabel={t('ringPanel.depth')}
        value={value === MIXED ? '' : value ? 'raised' : 'flat'}
        options={[{ value: 'flat' as const, label: t('ringPanel.depthFlat'), ...why }, { value: 'raised' as const, label: t('ringPanel.depthRaised'), ...why }]}
        onChange={(choice) => { if (choice) onChange({ depth: choice === 'raised' }); }}
        roving
      />
    </Row>
  );
}
