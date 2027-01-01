/** Answers as a worker gives them: each on a task of its own, after what the asker does next, and none while they are held. */
export class LateAnswers {
  private readonly held: (() => void)[] = [];
  private holds = 0;
  private under = 0;

  /** Resolves with `answer`, worked out once it is given. */
  give<T>(answer: () => T): Promise<T> {
    return new Promise((resolve, reject) => {
      const send = (): void => {
        this.under++;
        setTimeout(() => {
          this.under--;
          try {
            resolve(answer());
          } catch (error: unknown) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        });
      };
      if (this.holds > 0) this.held.push(send);
      else send();
    });
  }

  /** Holds every answer asked from now on; the function returned gives them. */
  hold(): () => void {
    this.holds++;
    return () => {
      this.holds--;
      if (this.holds === 0) for (const send of this.held.splice(0)) send();
    };
  }

  /** An answer is on its way. */
  get coming(): boolean {
    return this.under > 0;
  }

  /** An answer waits to be let go. */
  get waiting(): boolean {
    return this.held.length > 0;
  }
}
