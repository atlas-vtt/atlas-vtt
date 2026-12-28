import React, { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { App } from 'obsidian';
import type { StoreApi } from 'zustand';
import type { ViewAtlasState } from '../../storeFactory';
import type { TokenUpdates } from '../../types/viewState';
import type { TokenEntity } from '../../types';
import { CloseButton } from '../../packages/components/primitives/CloseButton';
import { Button } from '../../packages/components/primitives/button';
import { TooltipProvider } from '../../packages/components/primitives/tooltip';
import { useAnchoredTop } from '../../packages/components/primitives/useAnchoredTop';
import { AssetService } from '../../services/AssetService';
import { mapMeasurementSettings } from '../../services/mapMeasurementSettings';
import { mapMovementRules } from '../../services/mapMovementRules';
import type { SenseRules } from '../../creatures/tokenSensesResolver';
import { mapLightPresets } from '../../services/mapCollectionRules';
import { mapSenseRules } from '../../services/mapSenseRules';
import { rulesLookup } from '../../services/mapRules';
import { useStatblockSenses, type StatblockLink } from './useStatblockSenses';
import { useStatblockResourceDefaults } from './useStatblockResourceDefaults';
import { useStatblockSpeed } from './useStatblockSpeed';
import { ownSpeed } from '../../creatures/statblockSpeeds';
import { parseNumberInput } from './NumberOverrideField';
import { buildResourceEdits } from '../../resources/resourceEdits';
import type { ResourceDefinition, ResourceValue } from '../../resources/resourceTypes';
import { useEditTokenKeys } from './useEditTokenKeys';
import { TokenIdentitySection, TokenResourcesSection } from './EditTokenSections';
import type { TokenSpeedContext } from './TokenSpeedField';
import { TokenLightSection, TokenVisionSection, type TokenLightingContext } from './TokenLightingFields';
import { unitLabelFor, type MeasurementSettings } from '../../grid/measurementFormat';
import { unitScaleOf } from '../../lighting/lightingUnits';
import { maxLightRange } from '../../lighting/lightRanges';
import { lightForm, lightFromForm, visionForm, visionFromForm, type LightForm, type VisionForm } from '../../lighting/tokenLighting';
import { numberText, positiveNumber } from '../../utils/numberInput';
import { t } from '../../i18n';
import { sceneTokens } from '../../tokens/offMap';
import { everyLevelObjects } from '../../levels/levelObjects';
import { getDomHost } from '../../host/dom';
import { portalHost } from '../../host/portalHost';
import { EditTokenRing } from '../../ringPanel/EditTokenRing';
import type { PlacedLook } from '../../ringPanel/placedLook';
import { holdsPictures } from '../../ringPanel/heldPictures';
import { useKeptPictures } from '../../ringPanel/useKeptPictures';
import { storeHeldPictures } from '../../ringPanel/backgroundPicture';
import { showNotice } from '../../ui/notice';
import { DialogVellums } from '../../ringPanel/vellum/dialogVellum';

interface EditTokenValues {
  name: string;
  showNameplate: boolean;
  /** The token's own speed in game units; undefined follows the statblock. */
  speed: number | undefined;
  /** Maximum per resource key; undefined follows the statblock, or removes a resource the statblock lacks. */
  maxima: Record<string, number | undefined>;
  vision: VisionForm;
  light: LightForm;
  /** The token's own look, live colour and ring switch. */
  ring: PlacedLook;
}

interface EditTokenModalProps {
  app: App;
  token: TokenEntity;
  initial: EditTokenValues;
  /** The resources of the map's collection, in the order they show. */
  definitions: readonly ResourceDefinition[];
  lighting: TokenLightingContext;
  /** What a speed is typed and shown in on the token's map. */
  speedContext: TokenSpeedContext;
  /** The statblock the token links, whose senses it follows while it has none of its own. */
  statblock: StatblockLink | null;
  /** Saves the form; `resourceDefaults` is what the linked statblock gives each resource. Settles once it saved or said why not. */
  onSave: (values: EditTokenValues, resourceDefaults: Record<string, ResourceValue>) => Promise<void>;
  onClose: () => void;
}

/**
 * The Edit Token dialog: two columns of sections, the token's own on the left (name, resources,
 * vision) and the light it carries on the right, so the fields are read and tabbed through
 * column by column. A dialog too narrow for two columns stacks them in the same order.
 */
function EditTokenModalInner({ app, token, initial, definitions, lighting, speedContext, statblock, onSave, onClose }: EditTokenModalProps): React.ReactElement {
  const inherited = useStatblockSenses(statblock);
  const resourceDefaults = useStatblockResourceDefaults(statblock, definitions);
  const statblockSpeed = useStatblockSpeed(statblock, speedContext.settings);
  const [name, setName] = useState(initial.name);
  const [showNameplate, setShowNameplate] = useState(initial.showNameplate);
  const [speed, setSpeed] = useState(numberText(initial.speed));
  const [maxInputs, setMaxInputs] = useState<Record<string, string>>(
    () => Object.fromEntries(definitions.map(({ key }) => [key, numberText(initial.maxima[key])])),
  );
  const [vision, setVision] = useState(initial.vision);
  const [light, setLight] = useState(initial.light);
  const [ring, setRing] = useState(initial.ring);
  // What a save stores: the ring as last set, a vellum that came after the last draw included.
  const ringNow = useRef(initial.ring);
  const changeRing = (next: EditTokenValues['ring']): void => {
    ringNow.current = next;
    setRing(next);
  };
  const [vellums] = useState(() => new DialogVellums());
  useEffect(() => () => vellums.close(), [vellums]);
  // The pictures its ring panel chose from the computer are the dialog's until it closes.
  useKeptPictures(ring.look);
  const saving = useRef(false);
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  useAnchoredTop(dialog);
  const inputRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const context = { ...lighting, inherited };

  useEffect(() => {
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 50);
  }, []);

  const handleSave = (): void => {
    if (saving.current) return;
    saving.current = true;
    const values = {
      name,
      showNameplate,
      speed: positiveNumber(parseNumberInput(speed)),
      maxima: Object.fromEntries(definitions.map(({ key }) => [key, parseNumberInput(maxInputs[key] ?? '')])),
      vision,
      light,
    };
    // The vellum the dialog shows, or is still making, is saved with it.
    vellums.settled(() => {
      // Cancelled while it waited: nothing is saved.
      if (!vellums.open) return;
      void onSave({ ...values, ring: ringNow.current }, resourceDefaults).finally(() => { saving.current = false; });
    });
  };

  useEditTokenKeys(overlayRef, onClose, handleSave);

  return (
    <div ref={overlayRef} className="atlas-modal-overlay" onClick={onClose}>
      <div ref={setDialog} className="atlas-modal atlas-edit-token-modal" onClick={(e) => e.stopPropagation()}>
        <div className="atlas-modal-header">
          <h3>{t('editToken.title')}</h3>
          <CloseButton onClick={onClose} />
        </div>

        <div className="atlas-modal-body atlas-edit-token__body">
          <div className="atlas-edit-token__column">
            <TokenIdentitySection
              name={name}
              onNameChange={setName}
              showNameplate={showNameplate}
              onShowNameplateChange={setShowNameplate}
              nameRef={inputRef}
              speed={speed}
              onSpeedChange={setSpeed}
              speedContext={speedContext}
              statblockSpeed={statblockSpeed}
              ring={<EditTokenRing app={app} token={token} value={ring} onChange={changeRing} vellums={vellums} />}
            />
            {definitions.length > 0 && (
              <TokenResourcesSection
                definitions={definitions}
                values={maxInputs}
                onChange={(key, value) => setMaxInputs((current) => ({ ...current, [key]: value }))}
                defaults={resourceDefaults}
              />
            )}
            <TokenVisionSection vision={vision} onChange={setVision} context={context} />
          </div>
          <div className="atlas-edit-token__column">
            <TokenLightSection light={light} onChange={setLight} context={context} />
          </div>
        </div>

        <div className="atlas-modal-footer">
          <Button variant="outline" size="sm" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="default" size="sm" onClick={handleSave}>{t('common.save')}</Button>
        </div>
      </div>
    </div>
  );
}

/** What the rules the token's map plays by say about vision and light. */
function lightingContext(state: ViewAtlasState, app: App, rules: SenseRules, settings: MeasurementSettings): TokenLightingContext {
  const { unitType, unitName, unitDistance } = settings;
  return {
    unit: unitLabelFor(unitType, unitName),
    unitDistance,
    maxLightRange: maxLightRange(unitScaleOf({ unitDistance }, state.grid)),
    senses: rules,
    lightPresets: mapLightPresets(app, state),
  };
}

/**
 * Imperatively opens an Edit Token modal by mounting a React root.
 * Call from non-React code (e.g. InteractionController).
 * @param doc The document of the map the token is on.
 */
export function openEditTokenModal(
  token: TokenEntity,
  store: StoreApi<ViewAtlasState>,
  app: App,
  definitions: readonly ResourceDefinition[],
  doc: Document = activeDocument,
): void {
  const character = token.kind === 'character' ? token : undefined;
  // The senses of the map's rules and what they measure in, as its statblocks are read with.
  const rules = mapSenseRules(app, AssetService.getInstance(app), store.getState());
  const settings = mapMeasurementSettings(rulesLookup(app), store.getState());
  const lighting = lightingContext(store.getState(), app, rules, settings);
  const speedContext: TokenSpeedContext = { settings, defaultSpeed: mapMovementRules(app, store.getState().mapPath).speed };
  const statblock = character?.statblockPath ? { app, path: character.statblockPath, rules, speedKind: token.speedKind } : null;
  const container = getDomHost().createDiv(portalHost(doc), 'atlas-vtt-plugin atlas-vtt-root');
  const root = createRoot(container);

  const cleanup = (): void => {
    root.unmount();
    container.remove();
  };

  const initial: EditTokenValues = {
    name: character?.name ?? '',
    showNameplate: token.showNameplate ?? false,
    speed: ownSpeed(token),
    maxima: Object.fromEntries(definitions.map(({ key }) => [key, character?.resources?.[key]?.max])),
    vision: visionForm(token.vision, lighting.senses),
    light: lightForm(token.light, lighting.lightPresets),
    ring: { look: token.look, ringColor: token.ringColor, showRing: token.showRing },
  };

  /**
   * Saves what the form changed onto the token as the store has it now: the map goes on while
   * the modal is open (damage, a carried light, a move), and a field the GM did not touch must
   * not put back what the token had when the modal opened.
   */
  const handleSave = async (values: EditTokenValues, resourceDefaults: Record<string, ResourceValue>): Promise<void> => {
    // A picture the ring panel held is stored only now that the token is saved; where that fails, nothing is, and the dialog stays.
    let look = values.ring.look;
    if (holdsPictures(look)) {
      try {
        look = await storeHeldPictures(app, look);
      } catch (error) {
        console.error('[EditToken] The token\'s pictures could not be stored:', error);
        showNotice(t('ringPanel.picturesNotSaved'));
        return;
      }
    }
    // The token wherever it stands now: a floor it went to while the modal was open included
    const current = sceneTokens(everyLevelObjects(store.getState()))[token.id];
    const changed = <K extends keyof EditTokenValues>(key: K): boolean => JSON.stringify(values[key]) !== JSON.stringify(initial[key]);
    const maxima = definitions.filter(({ key }) => values.maxima[key] !== initial.maxima[key]);
    const updates: TokenUpdates = {
      ...(changed('name') && { name: values.name }),
      ...(changed('showNameplate') && { showNameplate: values.showNameplate }),
      ...(changed('speed') && { speed: values.speed }),
      ...(changed('vision') && { vision: visionFromForm(values.vision) }),
      ...(changed('light') && { light: lightFromForm(values.light) }),
      ...(changed('ring') && { look, ringColor: values.ring.ringColor, showRing: values.ring.showRing }),
      ...(maxima.length > 0 && current && buildResourceEdits(
        current.kind === 'character' ? current : {},
        maxima.map((definition) => ({ definition, max: values.maxima[definition.key] })),
        resourceDefaults,
      )),
    };
    if (current && Object.keys(updates).length > 0) store.getState().updateToken(token.id, updates);
    cleanup();
  };

  // Its own React root, so no provider above it: the vision switch's tooltip needs one.
  root.render(
    <TooltipProvider delayDuration={300}>
      <EditTokenModalInner
        app={app}
        token={token}
        initial={initial}
        lighting={lighting}
        speedContext={speedContext}
        statblock={statblock}
        definitions={definitions}
        onSave={handleSave}
        onClose={cleanup}
      />
    </TooltipProvider>,
  );
}
