/** The Obsidian DOM helpers the companion's DOM tests drive (`createDiv`, `createEl`), on jsdom's or the browser's elements. */
interface DivOptions {
  cls?: string;
  text?: string;
}

declare global {
  interface HTMLElement {
    createDiv(options?: DivOptions): HTMLDivElement;
    addClass(...classes: string[]): void;
  }
}

if (typeof HTMLElement !== 'undefined' && !('createDiv' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'createDiv', {
    value(this: HTMLElement, options: DivOptions = {}): HTMLDivElement {
      // This stands in for Obsidian's own helper, so it cannot use it.
      const div = this.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'div') as HTMLDivElement;
      if (options.cls) div.className = options.cls;
      if (options.text) div.textContent = options.text;
      this.appendChild(div);
      return div;
    },
  });
}

if (typeof HTMLElement !== 'undefined' && !('createEl' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'createEl', {
    value(this: HTMLElement, tag: string, options: DivOptions = {}): HTMLElement {
      // This stands in for Obsidian's own helper, so it cannot use it.
      const element = this.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElement;
      if (options.cls) element.className = options.cls;
      if (options.text) element.textContent = options.text;
      this.appendChild(element);
      return element;
    },
  });
}

if (typeof HTMLElement !== 'undefined' && !('addClass' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'addClass', {
    value(this: HTMLElement, ...classes: string[]): void {
      this.classList.add(...classes);
    },
  });
}

export {};
