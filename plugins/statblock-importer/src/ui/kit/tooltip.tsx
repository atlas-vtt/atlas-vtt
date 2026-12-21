import * as React from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { cn } from './cn';
import { noteTooltipDismissal } from './tooltipEscape';
import './tooltip.scss';

const ProviderMounted = React.createContext(false);

/**
 * Where tooltips open: the body of the document their trigger is in. Unset,
 * Radix uses the main window's; a tree rendered into another window (a popout) names its own.
 */
export const TooltipPortalContainer = React.createContext<HTMLElement | null>(null);

interface OpenStore {
  get: () => boolean;
  set: (open: boolean) => void;
  subscribe: (listener: () => void) => () => void;
}

function openStore(initial: boolean): OpenStore {
  let open = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => open,
    set: (next) => {
      if (next === open) return;
      open = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export function TooltipProvider({ disableHoverableContent = true, ...props }: React.ComponentProps<typeof TooltipPrimitive.Provider>): React.ReactElement {
  return (
    <ProviderMounted.Provider value={true}>
      <TooltipPrimitive.Provider disableHoverableContent={disableHoverableContent} {...props} />
    </ProviderMounted.Provider>
  );
}

const TooltipContent = React.forwardRef<
  React.ComponentRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, onEscapeKeyDown, ...props }, ref) => (
  <TooltipPrimitive.Portal container={React.useContext(TooltipPortalContainer) ?? undefined}>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn('tooltip-content', className)}
      {...props}
      // The tooltip closes on Escape and prevents the key's default; whoever else listens must not take that for a control that used the key.
      onEscapeKeyDown={(event) => {
        noteTooltipDismissal(event);
        onEscapeKeyDown?.(event);
      }}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = TooltipPrimitive.Content.displayName;

interface LabelTooltipProps {
  label: string;
  /** Describes `children` instead of naming them, for controls whose visible text already names them. */
  describe?: boolean;
  /** For a sentence or two of explanation: the label wraps instead of running on one line. */
  multiline?: boolean;
  /** Shows nothing while false, as for a text shown whole: `children` keep their place and name. */
  shown?: boolean;
  children: React.ReactElement;
}

/**
 * Wraps `children` in the shared tooltip and names it for assistive tech.
 * The name is set through `aria-labelledby`, which takes precedence over an
 * `aria-label` on `children`. Never give `children` a `title`: it adds the browser's tooltip.
 *
 * Uses `disableHoverableContent` (the tooltip has `pointer-events: none`) so leaving a trigger closes
 * immediately instead of relying on Radix's grace-area `document` `pointermove` listener, which never
 * receives events from Obsidian popout windows. Controlled via `openStore` so rapid re-hover and popout
 * window scroll/blur dismiss reliably too.
 */
export function LabelTooltip({ label, describe = false, multiline = false, shown = true, children }: LabelTooltipProps): React.ReactElement {
  const labelId = React.useId();
  const hasProvider = React.useContext(ProviderMounted);
  const portal = React.useContext(TooltipPortalContainer);
  const [held] = React.useState(() => openStore(false));
  const open = React.useSyncExternalStore(held.subscribe, held.get);
  const effectiveOpen = shown && open;

  React.useEffect(() => {
    if (!effectiveOpen) return undefined;
    const win = portal?.ownerDocument.defaultView;
    if (!win || win === window) return undefined;
    const close = (): void => held.set(false);
    win.addEventListener('scroll', close, { capture: true });
    win.addEventListener('blur', close);
    return () => {
      win.removeEventListener('scroll', close, { capture: true });
      win.removeEventListener('blur', close);
    };
  }, [effectiveOpen, portal, held]);

  const tooltip = (
    <TooltipPrimitive.Root
      disableHoverableContent
      open={effectiveOpen}
      onOpenChange={(next) => held.set(shown ? next : false)}
    >
      <TooltipPrimitive.Trigger asChild {...(describe ? { 'aria-describedby': labelId } : { 'aria-labelledby': labelId })}>{children}</TooltipPrimitive.Trigger>
      <span id={labelId} hidden>{label}</span>
      <TooltipContent side="top" sideOffset={10}>
        <div className="tooltip-inner">
          <span className={cn('tooltip-label', multiline && 'tooltip-label--multiline')}>{label}</span>
        </div>
      </TooltipContent>
    </TooltipPrimitive.Root>
  );
  return hasProvider ? tooltip : <TooltipProvider delayDuration={300}>{tooltip}</TooltipProvider>;
}
