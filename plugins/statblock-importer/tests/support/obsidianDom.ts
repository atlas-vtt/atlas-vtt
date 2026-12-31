/** The Obsidian DOM helpers the companion's DOM tests drive (`createDiv`, `createEl`, `createFragment`, `empty`, `setCssProps`, `instanceOf`), on jsdom's or the browser's elements. */
interface ElementOptions {
  cls?: string;
  text?: string;
  type?: string;
}

declare global {
  interface HTMLElement {
    createDiv(options?: ElementOptions): HTMLDivElement;
    addClass(...classes: string[]): void;
  }
}

function makeElement(doc: Document, tag: string, options: ElementOptions = {}): HTMLElement {
  // This stands in for Obsidian's own helper, so it cannot use it.
  const element = doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElement;
  if (options.cls) element.className = options.cls;
  if (options.text) element.textContent = options.text;
  if (options.type) element.setAttribute('type', options.type);
  return element;
}

if (typeof HTMLElement !== 'undefined' && !('createDiv' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'createDiv', {
    configurable: true,
    value(this: HTMLElement, options: ElementOptions = {}): HTMLDivElement {
      const div = makeElement(this.ownerDocument, 'div', options) as HTMLDivElement;
      this.appendChild(div);
      return div;
    },
  });
}

if (typeof HTMLElement !== 'undefined' && !('createEl' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'createEl', {
    configurable: true,
    value(this: HTMLElement, tag: string, options: ElementOptions = {}): HTMLElement {
      const element = makeElement(this.ownerDocument, tag, options);
      this.appendChild(element);
      return element;
    },
  });
}

if (typeof HTMLElement !== 'undefined' && !('empty' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'empty', {
    configurable: true,
    value(this: HTMLElement): void {
      this.replaceChildren();
    },
  });
}

if (typeof HTMLElement !== 'undefined' && !('addClass' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'addClass', {
    configurable: true,
    value(this: HTMLElement, ...classes: string[]): void {
      this.classList.add(...classes);
    },
  });
}

if (typeof HTMLElement !== 'undefined' && !('setCssProps' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'setCssProps', {
    configurable: true,
    value(this: HTMLElement, props: Record<string, string>): void {
      for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
    },
  });
}

if (typeof DocumentFragment !== 'undefined' && !('createEl' in DocumentFragment.prototype)) {
  Object.defineProperty(DocumentFragment.prototype, 'createEl', {
    configurable: true,
    value(this: DocumentFragment, tag: string, options: ElementOptions = {}): HTMLElement {
      const element = makeElement(this.ownerDocument ?? document, tag, options);
      this.appendChild(element);
      return element;
    },
  });
}

if (typeof Node !== 'undefined' && !('instanceOf' in Node.prototype)) {
  Object.defineProperty(Node.prototype, 'instanceOf', {
    configurable: true,
    value(this: Node, type: new () => unknown): boolean {
      return this instanceof type;
    },
  });
}

if (typeof document !== 'undefined') {
  const scope = globalThis as unknown as Record<string, unknown>;
  if (!('createDiv' in scope)) scope.createDiv = (options?: ElementOptions) => makeElement(document, 'div', options);
  if (!('createEl' in scope)) scope.createEl = (tag: string, options?: ElementOptions) => makeElement(document, tag, options);
  if (!('createFragment' in scope)) scope.createFragment = () => document.createDocumentFragment();
}

export {};
