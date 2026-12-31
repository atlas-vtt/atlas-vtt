interface NodeModules {
  fs: typeof import('node:fs');
  crypto: typeof import('node:crypto');
  zlib: typeof import('node:zlib');
}

/** Older Electron installers expose require on both the window and the PDF worker, before Node had getBuiltinModule. */
export function nodeBuiltin<K extends keyof NodeModules>(name: K): NodeModules[K] | null {
  if (typeof process === 'undefined' || !process.versions?.node) return null;
  try {
    if (typeof process.getBuiltinModule === 'function') return process.getBuiltinModule(name) ?? null;
    const scope = typeof window === 'undefined' ? self : window;
    const load: unknown = Reflect.get(scope, 'require');
    if (typeof load !== 'function') return null;
    return (Reflect.apply(load, scope, [name]) as NodeModules[K] | undefined) ?? null;
  } catch {
    return null;
  }
}
