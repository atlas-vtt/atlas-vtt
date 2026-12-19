export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/** Cross-window DOM element guard (`instanceof Element` fails in popout windows; `Partial<Element>` expands every DOM member in TypeScript). */
export function isElement(value: unknown): value is Element {
  return typeof value === 'object' && value !== null && 'closest' in value && typeof (value as { closest?: unknown }).closest === 'function';
}
