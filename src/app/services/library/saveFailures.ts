/** A save that could not write the cache, this device's index, after every library file it owed was written. */
export class CacheWriteError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'CacheWriteError';
  }
}

/** A save that could not write or trash the library files at `paths`; the cache may have failed too (`cause`). */
export class LibraryFilesError extends Error {
  constructor(readonly paths: readonly string[], cause?: unknown) {
    super(`Atlas could not save ${paths.length} library file${paths.length === 1 ? '' : 's'} (${paths[0]})`, { cause });
    this.name = 'LibraryFilesError';
  }
}
