import { getDomHost } from '../../../../host/dom';
import { contextAnswers, describeShaderFailures, shaderLinkFailures, startShaderLinks, type ShaderFailure, type ShaderLinks } from '../../../lighting/engine/shaderCheck';
import { rendererName } from '../../../utils/rendererName';
import { depthPasses, depthSources } from './depthPrograms';
import type { Outlines } from './placeGlsl';

/** How often the graphics process is asked whether it is done, in milliseconds. */
const ASKED_EVERY = 30;
/** A wall-clock jump past this between polls means the machine slept or the process was frozen, not that a shader crashed the GPU. */
const SLEEP_GAP_MS = 10_000;

/** The two stages of linking an outline set: `main` unblocks opaque tokens (`body` + `shadow`, or `whole` for `live`); `whole` unblocks translucent ones. */
export type LinkStage = 'main' | 'whole';
export type LinkOutcome = 'linked' | 'failed' | 'crashed' | 'retry' | 'unavailable';

/** Waits `ASKED_EVERY` ms, waking at once when a hidden window returns to sight so throttled background timers do not hold tokens flat. */
function pause(doc: Document): Promise<void> {
  return new Promise((done) => {
    let settled = false;
    const wake = (): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      doc.removeEventListener('visibilitychange', onVisible);
      done();
    };
    const onVisible = (): void => { if (doc.visibilityState === 'visible') wake(); };
    const timer = window.setTimeout(wake, ASKED_EVERY);
    doc.addEventListener('visibilitychange', onVisible);
  });
}

/** A context apart from any view's. */
const ownContext = (): WebGL2RenderingContext | null => getDomHost().createCanvas(undefined, { width: 1, height: 1 }).getContext('webgl2');

let slow: boolean | null = null;
let sharedGl: WebGL2RenderingContext | null = null;

function acquireContext(): WebGL2RenderingContext | null {
  if (sharedGl && !sharedGl.isContextLost()) return sharedGl;
  sharedGl = ownContext();
  return sharedGl;
}

/** Releases the temporary WebGL2 context shared across a background link queue once the queue drains. */
export function releaseLinkContext(): void {
  const gl = sharedGl;
  sharedGl = null;
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
}

/**
 * Whether the browser takes seconds to compile the shaders of 3D tokens, and keeps what it compiled for every canvas:
 * Chromium on Direct3D, where they go through Microsoft's compiler. Firefox, which ends that name otherwise, keeps nothing.
 * Leaves `slow` undecided if no context could be created now (e.g. context limit or restarting GPU process).
 */
export function compilesSlowly(): boolean {
  if (slow !== null) return slow;
  if (typeof WebGL2RenderingContext === 'undefined') return (slow = false);
  const gl = ownContext();
  if (!gl) return false;
  slow = namesDirect3D(rendererName(gl));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return slow;
}
export const namesDirect3D = (renderer: string): boolean => renderer.endsWith(', D3D11)');

const allCompleted = (gl: WebGL2RenderingContext, parallel: KHR_parallel_shader_compile | null, links: ShaderLinks['links']): boolean =>
  !parallel || links.every(({ program }) => !program || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) === true);

/**
 * Has the browser compile every program that `outlines` actually uses, on threads of its own, reporting `main` (`body` +
 * `shadow`, or `whole` for `live`) as soon as it finishes without waiting for `whole` to finish. Reuses one context across
 * queued calls (`releaseLinkContext` frees it when idle). Distinguishes sleep/hidden context loss (`retry`) from an active
 * GPU process crash (`crashed`) and from unavailable contexts (`unavailable`).
 */
export async function linkOutlines(outlines: Outlines, onStage?: (stage: LinkStage, linked: boolean) => void): Promise<LinkOutcome> {
  const gl = acquireContext();
  if (!gl) return 'unavailable';
  const doc = getDomHost().mainDocument();
  let hid = doc.visibilityState === 'hidden';
  let slept = false;
  const onVisibility = (): void => { if (doc.visibilityState === 'hidden') hid = true; };
  doc.addEventListener('visibilitychange', onVisibility);
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const passes = depthPasses(outlines);
  const started = startShaderLinks(gl, depthSources(outlines, passes));
  const hasSeparateWhole = outlines !== 'live';
  const mainLinks = hasSeparateWhole ? started.links.slice(0, 2) : started.links;
  const wholeLinks = hasSeparateWhole ? started.links.slice(2) : [];
  let mainDone = false;
  let wholeDone = wholeLinks.length === 0;
  const failures: ShaderFailure[] = [];
  let lastTick = Date.now();
  // Chromium says so only later where its graphics process died: until then every link fails, with no word from the driver.
  let gone = false;
  const died = (found: readonly ShaderFailure[]): boolean => (gone = gl.isContextLost() || (found.length > 0 && !contextAnswers(gl)));
  try {
    while (!gl.isContextLost()) {
      if (!mainDone && allCompleted(gl, parallel, mainLinks)) {
        mainDone = true;
        const found = shaderLinkFailures({ gl, links: mainLinks });
        if (died(found)) break;
        failures.push(...found);
        const ok = found.length === 0;
        onStage?.('main', ok);
        if (wholeDone) {
          onStage?.('whole', ok);
          break;
        }
      }
      if (mainDone && !wholeDone && allCompleted(gl, parallel, wholeLinks)) {
        wholeDone = true;
        const found = shaderLinkFailures({ gl, links: wholeLinks });
        if (died(found)) break;
        failures.push(...found);
        onStage?.('whole', found.length === 0);
        break;
      }
      await pause(doc);
      const now = Date.now();
      if (now - lastTick > SLEEP_GAP_MS) slept = true;
      lastTick = now;
    }
    if (gone || gl.isContextLost()) {
      releaseLinkContext();
      if (hid || slept) return 'retry';
      console.error('Atlas: tokens are drawn flat, the graphics process stopped while compiling 3D token shaders.');
      return 'crashed';
    }
    if (failures.length > 0) {
      console.error(`Atlas: tokens are drawn flat, this graphics device cannot draw them in 3D:\n${describeShaderFailures(failures)}`);
      return 'failed';
    }
    return 'linked';
  } finally {
    doc.removeEventListener('visibilitychange', onVisibility);
  }
}

/** Links all programs of `outlines` in the background and releases the probe context; true when every program linked. */
export async function linkAhead(outlines: Outlines): Promise<boolean> {
  try {
    return (await linkOutlines(outlines)) === 'linked';
  } finally {
    releaseLinkContext();
  }
}
