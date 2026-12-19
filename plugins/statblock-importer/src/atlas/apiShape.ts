/**
 * Reading Atlas's API by its shape, never by importing Atlas: each part is checked before it is used, and a part
 * Atlas does not have reads as `null`.
 */

export type Call = (...args: readonly unknown[]) => unknown;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/** `owner[name]` as a call on `owner`, or `null` where it is no function. */
export function callOf(owner: unknown, name: string): Call | null {
  if (!isRecord(owner)) return null;
  const method = owner[name];
  if (typeof method !== 'function') return null;
  return (...args) => {
    const answer: unknown = Reflect.apply(method, owner, args);
    return answer;
  };
}

/** The items of `value` that `read` takes; nothing where it is no list. */
export function listOf<T>(value: unknown, read: (item: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.flatMap((item: unknown) => {
    const taken = read(item);
    return taken === null ? [] : [taken];
  }) : [];
}

/** What Atlas answered to a listener's subscribing, as the way to stop: a call to it where it is one. */
export function removeOf(value: unknown): () => void {
  return () => {
    if (typeof value === 'function') Reflect.apply(value, undefined, []);
  };
}
