import { vi } from 'vitest';

/** A canvas for a window without one: every letter as wide as half its height, and a PNG that says what was written on it, and where. */
export function standInCanvas(): void {
  class LetterCanvas {
    private written = '';
    private font = 0;
    constructor(readonly width: number, readonly height: number) {}

    getContext(): unknown {
      const { width, height } = this;
      const size = (): number => this.font;
      const write = (text: string, x: number, y: number): void => {
        this.written = `${text} ${width}x${height} at ${Math.round(x)},${Math.round(y)}`;
      };
      const set = (font: string): void => {
        this.font = Number(/(\d+)px/.exec(font)?.[1] ?? 0);
      };
      return {
        set font(font: string) { set(font); },
        fillRect: () => undefined,
        measureText: (text: string) => ({ width: (text.length * size()) / 2, actualBoundingBoxAscent: size() * 0.7, actualBoundingBoxDescent: 0 }),
        fillText: write,
      };
    }

    convertToBlob(): Promise<Blob> {
      const { buffer } = Uint8Array.from(new TextEncoder().encode(this.written));
      // jsdom's Blob hands out no bytes.
      return Promise.resolve({ arrayBuffer: () => Promise.resolve(buffer) } as Blob);
    }
  }
  vi.stubGlobal('OffscreenCanvas', LetterCanvas);
}
