import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useStore } from 'zustand';
import { useAtlasSettings, useHotkeyLabels } from '../../keyboard/useMapHotkeys';
import { canRunMapHotkeys, matchesMapHotkey, type HeldWidgetHotkeyId } from '../../keyboard/mapHotkeys';
import type { WidgetSyncService, WidgetAnimationType, WidgetAnimationPayloads } from '../../services/WidgetSyncService';
import type { ViewAtlasStore } from '../../storeFactory';
import type { AnyWidget } from '../../types/widgetTypes';
import { TimerWidgetDisplay, type TimerWidgetControls } from './TimerWidgetDisplay';
import { CounterWidgetDisplay } from './CounterWidgetDisplay';
import { ClockWidgetDisplay } from './ClockWidgetDisplay';
import { isSteppedWidget, stepCounter } from '../../utils/counterWidget';
import { useWidgetStack } from './useWidgetStack';
import { listedWidgets, useHeldWidgets, useWidgetBarMotion } from './useWidgetBarMotion';
import { useClearOfWindowControls } from './useClearOfWindowControls';
import { t } from '../../i18n';
import { useCoarsePointer } from '../../platform/useCoarsePointer';

interface ResponsiveWidgetBarProps {
  isPlayerView?: boolean;
  store: ViewAtlasStore;
  viewId?: string;
  widgetSyncService?: WidgetSyncService;
}

export function ResponsiveWidgetBar({ isPlayerView = false, store, viewId, widgetSyncService }: ResponsiveWidgetBarProps): React.JSX.Element | null {
  const settings = useAtlasSettings();
  const hotkeyLabel = useHotkeyLabels();
  // Initialize all refs first
  const componentId = useRef(viewId || `widget-bar-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`).current;
  const timeoutRef = useRef<number | null>(null);
  const heldKeys = useRef<Set<string>>(new Set());
  const heldCodes = useRef(new Map<string, number>());
  const pulseTimeouts = useRef<Map<string, number>>(new Map());
  const flashTimeouts = useRef<Set<number>>(new Set());
  const pulseIntensity = useRef<Map<string, number>>(new Map());
  const timerControls = useRef(new Map<string, TimerWidgetControls>());
  const heldWidgetActions = useRef<Partial<Record<HeldWidgetHotkeyId, () => void>>>({});
  
  // Select only what this component renders so drag ticks and selection
  // changes elsewhere in the store do not re-render the widget bar.
  const storedWidgetSettings = useStore(store, (state) => state.widgetSettings);
  const [isActive, setIsActive] = useState(true);
  const [activeWidgets, setActiveWidgets] = useState<Set<string>>(new Set());
  const [pulsingWidgets, setPulsingWidgets] = useState<Set<string>>(new Set());
  const [heldNumberKeys, setHeldNumberKeys] = useState<Set<number>>(new Set());
  
  const listed = listedWidgets(storedWidgetSettings, isPlayerView);
  // For player view, always show widgets regardless of globalVisible setting
  const shown = listed.length > 0 && (isPlayerView || storedWidgetSettings?.globalVisible !== false);
  // The widgets a leaving bar still shows when the last one was switched off or deleted
  const visibleWidgets = useHeldWidgets(listed);
  const visibleWidgetsRef = useRef(visibleWidgets);
  visibleWidgetsRef.current = visibleWidgets;

  const stack = useWidgetStack(visibleWidgets.map((widget) => widget.id), storedWidgetSettings);
  const { drawn, leaving } = useWidgetBarMotion(store, isPlayerView, shown, stack);
  // A finger has no arrival to wake the bar with, and a bar that woke under a tap would move what was tapped.
  const awake = useCoarsePointer() || isActive || stack.state === 'open';
  const windowControls = useClearOfWindowControls(awake);

  // Reset timer for active state
  const resetActiveTimer = useCallback(() => {
    if (timeoutRef.current) {
      window.clearTimeout(timeoutRef.current);
    }
    
    setIsActive(true);
    // Broadcast widget bar active state
    if (widgetSyncService) {
      widgetSyncService.broadcastWidgetAnimation(componentId, 'active', 'widget-bar', { isActive: true });
    }
    
    timeoutRef.current = window.setTimeout(() => {
      setIsActive(false);
      // Broadcast widget bar passive state
      if (widgetSyncService) {
        widgetSyncService.broadcastWidgetAnimation(componentId, 'active', 'widget-bar', { isActive: false });
      }
    }, 4000);
  }, [componentId, widgetSyncService]);
  
  // Helper to broadcast animations
  const broadcastAnimation = useCallback(<T extends WidgetAnimationType>(animationType: T, widgetId: string, data?: WidgetAnimationPayloads[T]): void => {
    if (widgetSyncService) {
      widgetSyncService.broadcastWidgetAnimation(componentId, animationType, widgetId, data);
    }
  }, [widgetSyncService, componentId]);
  
  /** A short-lived visual state change, cancelled if the bar unmounts before it fires. */
  const later = useCallback((run: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      flashTimeouts.current.delete(id);
      run();
    }, ms);
    flashTimeouts.current.add(id);
  }, []);

  useEffect(() => {
    const flashes = flashTimeouts.current;
    const pulses = pulseTimeouts.current;
    return () => {
      flashes.forEach(id => window.clearTimeout(id));
      pulses.forEach(id => window.clearTimeout(id));
    };
  }, []);

  // Handle any interaction
  const handleInteraction = useCallback((widgetId?: string) => {
    resetActiveTimer();
    
    if (widgetId) {
      setActiveWidgets(prev => new Set(prev).add(widgetId));
      // Broadcast active state
      broadcastAnimation('active', widgetId, { duration: 150 });
      
      later(() => {
        setActiveWidgets(prev => {
          const next = new Set(prev);
          next.delete(widgetId);
          return next;
        });
      }, 150);
    }
  }, [resetActiveTimer, broadcastAnimation, later]);
  
  
  
  // Trigger pulse animation with stacking intensity
  const triggerPulse = useCallback((widgetId: string) => {
    // Clear existing timeout if any
    const existingTimeout = pulseTimeouts.current.get(widgetId);
    if (existingTimeout) {
      window.clearTimeout(existingTimeout);
    }
    
    // Increase intensity for rapid clicks (max 3)
    const currentIntensity = pulseIntensity.current.get(widgetId) || 0;
    const newIntensity = Math.min(currentIntensity + 1, 3);
    pulseIntensity.current.set(widgetId, newIntensity);
    
    // Add to pulsing widgets
    setPulsingWidgets(prev => new Set(prev).add(widgetId));
    
    // Broadcast the pulse animation
    broadcastAnimation('pulse', widgetId, { intensity: newIntensity });
    
    // Set new timeout
    const timeout = window.setTimeout(() => {
      setPulsingWidgets(prev => {
        const next = new Set(prev);
        next.delete(widgetId);
        return next;
      });
      pulseTimeouts.current.delete(widgetId);
      pulseIntensity.current.delete(widgetId);
    }, 150);
    
    pulseTimeouts.current.set(widgetId, timeout);
  }, [broadcastAnimation]);
  
  // Initialize with active state
  useEffect(() => {
    resetActiveTimer();
    return () => {
      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, [resetActiveTimer]);
  
  // Listen for animation events from other views
  useEffect(() => {
    if (!widgetSyncService) {
      return;
    }
    
    const unsubscribe = widgetSyncService.subscribeToAnimations(componentId, (animationState) => {
      const { animationType, widgetId, data } = animationState;
      
      switch (animationType) {
        case 'pulse':
          // Trigger pulse animation
          setPulsingWidgets(prev => new Set(prev).add(widgetId));
          if (data?.intensity) {
            pulseIntensity.current.set(widgetId, data.intensity);
          }
          later(() => {
            setPulsingWidgets(prev => {
              const next = new Set(prev);
              next.delete(widgetId);
              return next;
            });
            pulseIntensity.current.delete(widgetId);
          }, 150);
          break;
          
        case 'active':
          // Handle widget bar active/passive state
          if (widgetId === 'widget-bar' && data?.isActive !== undefined) {
            setIsActive(data.isActive);
            // Reset timer without broadcasting (to avoid infinite loop)
            if (data.isActive && timeoutRef.current) {
              window.clearTimeout(timeoutRef.current);
              timeoutRef.current = window.setTimeout(() => {
                setIsActive(false);
                // Don't broadcast here - let the original view handle it
              }, 4000);
            }
          } else {
            // Show active state for individual widgets
            setActiveWidgets(prev => new Set(prev).add(widgetId));
            if (data?.duration) {
              later(() => {
                setActiveWidgets(prev => {
                  const next = new Set(prev);
                  next.delete(widgetId);
                  return next;
                });
              }, data.duration);
            }
          }
          break;
          
        case 'key-held':
          // Update held keys display
          if (data?.keyNumber !== undefined) {
            if (data.held) {
              setHeldNumberKeys(prev => new Set(prev).add(data.keyNumber));
            } else {
              setHeldNumberKeys(prev => {
                const next = new Set(prev);
                next.delete(data.keyNumber);
                return next;
              });
            }
          }
          break;
      }
    });
    
    return unsubscribe;
  }, [componentId, widgetSyncService, later]);
  
  // Keyboard shortcut tracking. Listens in the capture phase so a held widget's
  // keys (e.g. Space) win over the map shortcuts that share them.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (!canRunMapHotkeys(e, viewId)) return;
      if (heldKeys.current.size > 0) {
        const actions = heldWidgetActions.current;
        const held = (Object.keys(actions) as HeldWidgetHotkeyId[]).find(id => matchesMapHotkey(e, id, settings));
        if (held) {
          e.preventDefault();
          actions[held]?.();
          return;
        }
      }
      const num = ([1, 2, 3, 4, 5] as const).find(n => matchesMapHotkey(e, `widget${n}`, settings));
      if (!num) return;
      // While the dice tray is open the number keys add its dice (by their place in its row), not hold a widget.
      if (/^[1-9]$/.test(e.key) && store.getState().isDiceTrayOpen) return;
      e.preventDefault();
      heldKeys.current.add(String(num));
      heldCodes.current.set(e.code || e.key, num);
      handleInteraction();
      const held = visibleWidgetsRef.current[num - 1];
      if (held) stack.raise(held.id);
      setHeldNumberKeys(prev => new Set(prev).add(num));
      broadcastAnimation('key-held', 'number-key', { keyNumber: num, held: true });
    };

    const handleKeyUp = (e: KeyboardEvent): void => {
      const num = heldCodes.current.get(e.code || e.key);
      if (!num) return;
      heldCodes.current.delete(e.code || e.key);
      heldKeys.current.delete(String(num));
      setHeldNumberKeys(prev => { const next = new Set(prev); next.delete(num); return next; });
      broadcastAnimation('key-held', 'number-key', { keyNumber: num, held: false });
    };

    const handleBlur = (): void => {
      heldKeys.current.clear();
      heldCodes.current.clear();
      // Clear all possible held keys (1-5)
      for (let i = 1; i <= 5; i++) {
        broadcastAnimation('key-held', 'number-key', { keyNumber: i, held: false });
      }
      setHeldNumberKeys(new Set());
    };
    
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [handleInteraction, broadcastAnimation, settings, viewId, stack.raise]);
  
  const handleCounterValueChange = useCallback((widgetId: string) => {
    triggerPulse(widgetId);
    handleInteraction();
  }, [triggerPulse, handleInteraction]);

  // Hold 1-5 to target the widget at that position
  const heldWidget = (): AnyWidget | undefined => {
    const position = ([1, 2, 3, 4, 5] as const).find(n => heldKeys.current.has(String(n)));
    return position ? visibleWidgetsRef.current[position - 1] : undefined;
  };

  const stepHeldWidget = (delta: number): void => {
    const target = heldWidget();
    if (target && isSteppedWidget(target)) {
      stepCounter(store, target.id, delta);
      handleInteraction(target.id);
    }
  };

  const controlHeldTimer = (action: keyof TimerWidgetControls): void => {
    const target = heldWidget();
    if (target?.type === 'timer') timerControls.current.get(target.id)?.[action]();
  };

  heldWidgetActions.current = {
    increase: () => stepHeldWidget(1),
    increaseAlt: () => stepHeldWidget(1),
    decrease: () => stepHeldWidget(-1),
    ...(isPlayerView ? {} : { timerPlayPause: () => controlHeldTimer('togglePlay'), timerReset: () => controlHeldTimer('reset') }),
  };

  if (!drawn) return null;

  return (
    <div
      onMouseEnter={(event) => {
        handleInteraction();
        windowControls.clear(event.currentTarget);
      }}
      onMouseLeave={resetActiveTimer}
      ref={stack.barRef}
      style={{ ...stack.barStyle, ...windowControls.style }}
      className={`atlas-widget-bar ${awake ? 'active' : 'passive'}${leaving ? ' atlas-widget-bar--leaving' : ''}`}
      data-stack={stack.state}
    >
      <div ref={stack.rowsRef} className="atlas-widget-container" tabIndex={-1} inert={leaving || stack.state === 'closed'} onClick={stack.raiseClicked}>
        {visibleWidgets.map((widget, index) => {
          const position = index < 5 ? index + 1 : null;
          const shared = {
            store,
            isActive: activeWidgets.has(widget.id),
            isPulsing: pulsingWidgets.has(widget.id),
            pulseIntensity: pulseIntensity.current.get(widget.id) || 1,
            position,
            shortcutLabel: position ? hotkeyLabel(`widget${position as 1 | 2 | 3 | 4 | 5}`) : undefined,
            isKeyHeld: !!position && heldNumberKeys.has(position),
            onInteraction: handleInteraction,
          };
          if (widget.type === 'timer') {
            const registerControls = (controls: TimerWidgetControls | null): (() => void) | undefined => {
              if (!controls) return undefined;
              timerControls.current.set(widget.id, controls);
              return () => { timerControls.current.delete(widget.id); };
            };
            return <TimerWidgetDisplay key={widget.id} ref={registerControls} widget={widget} isPlayerView={isPlayerView} {...shared} />;
          }
          if (widget.type === 'clock') {
            return <ClockWidgetDisplay key={widget.id} widget={widget} onValueChange={handleCounterValueChange} {...shared} />;
          }
          return <CounterWidgetDisplay key={widget.id} widget={widget} onValueChange={handleCounterValueChange} {...shared} />;
        })}
      </div>
      {stack.state === 'closed' && (
        <button
          ref={stack.openerRef}
          type="button"
          className="atlas-widget-stack-opener"
          aria-label={t('widgets.spreadStack', { count: visibleWidgets.length })}
          onClick={stack.spread}
        >
          <span className="atlas-widget-stack-count">{visibleWidgets.length}</span>
        </button>
      )}
    </div>
  );
}
