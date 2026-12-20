import React from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cls } from './classes';
import { cn } from './cn';

export interface SliderProps extends Omit<React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>, 'value' | 'defaultValue' | 'onValueChange'> {
  value: number;
  onValueChange: (value: number) => void;
  /** Reads the value aloud as the slider shows it, e.g. 10 as "10%". */
  getValueText?: (value: number) => string;
}

/** Atlas's slider (`primitives/slider.tsx`): a Radix track, its filled range and one thumb that rides on the track's centre line. */
export const Slider = React.forwardRef<React.ComponentRef<typeof SliderPrimitive.Root>, SliderProps>(
  ({ value, onValueChange, getValueText, className, 'aria-labelledby': labelledBy, ...rest }, ref) => (
    <SliderPrimitive.Root
      {...rest}
      ref={ref}
      className={cn(cls('slider'), className)}
      value={[value]}
      onValueChange={(values: number[]) => onValueChange(values[0] ?? value)}
    >
      <SliderPrimitive.Track className={cls('slider__track')}>
        <SliderPrimitive.Range className={cls('slider__range')} />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className={cls('slider__thumb')} aria-labelledby={labelledBy} aria-valuetext={getValueText?.(value)} />
    </SliderPrimitive.Root>
  ),
);
Slider.displayName = 'Slider';
