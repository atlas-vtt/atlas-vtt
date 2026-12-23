/**
 * Which statblocks have the two names of a field (`hp` and `hit_points`) for one field, as asked where a campaign keeps
 * a character's number by the one while a scene shows it by the other: read once, remembered until `clear`.
 */
export class FieldNames {
  /** By the statblock's path; undefined while it is being read. */
  private answers = new Map<string, boolean | undefined>();

  /** `known` is told whenever an answer came. */
  constructor(private readonly read: (statblockPath: string) => Promise<boolean>, private readonly known: () => void) {}

  /** Undefined until the statblock is read, which this asks for. Without one there is nothing to tell the names apart. */
  areOne(statblockPath: string | undefined): boolean | undefined {
    if (!statblockPath) return true;
    const { answers } = this;
    if (!answers.has(statblockPath)) {
      answers.set(statblockPath, undefined);
      void this.read(statblockPath).catch(() => true).then((one) => {
        // Cleared meanwhile: whoever still wants to know has asked again
        if (this.answers !== answers) return;
        answers.set(statblockPath, one);
        this.known();
      });
    }
    return answers.get(statblockPath);
  }

  clear(): void {
    this.answers = new Map();
  }
}
