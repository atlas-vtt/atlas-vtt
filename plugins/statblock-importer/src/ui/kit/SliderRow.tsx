import React, { useId } from 'react';
import { cls } from './classes';
import { Slider } from './Slider';

export interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** The value as the row shows it and a screen reader hears it, e.g. 10 as "10%". */
  format: (value: number) => string;
  onChange: (value: number) => void;
}

/** Atlas's menu slider row (`DropdownSliderRow`): name and value over the track. */
export function SliderRow({ label, value, min, max, step = 1, format, onChange }: SliderRowProps): React.ReactElement {
  const labelId = useId();
  return (
    <div className={cls('slider-row')}>
      <div className={cls('slider-row__head')}>
        <span id={labelId} className={cls('slider-row__label')}>{label}</span>
        <span className={cls('slider-row__value')}>{format(value)}</span>
      </div>
      <Slider aria-labelledby={labelId} value={value} min={min} max={max} step={step} getValueText={format} onValueChange={onChange} />
    </div>
  );
}
