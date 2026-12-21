import type postcss from 'postcss';

/**
 * The cascade of a stylesheet for one element, as a browser takes it, for the rules outside at-rules: jsdom lays nothing
 * out and its `getComputedStyle` ignores specificity, so a rule that wins in the browser would lose here.
 */

type Specificity = readonly [number, number, number];

/** `selector` with each `:name(...)` group handed to `replace` with its name and inside. */
function replaceFunctional(selector: string, replace: (name: string, inside: string) => string): string {
  let out = '';
  for (let at = 0; at < selector.length;) {
    const open = /^:(where|is|not|has|matches)\(/.exec(selector.slice(at));
    if (!open) {
      out += selector[at];
      at += 1;
      continue;
    }
    let depth = 1;
    let end = at + open[0].length;
    for (; end < selector.length && depth > 0; end++) {
      if (selector[end] === '(') depth++;
      else if (selector[end] === ')') depth--;
    }
    out += replace(open[1] ?? '', selector.slice(at + open[0].length, end - 1));
    at = end;
  }
  return out;
}

const higher = (a: Specificity, b: Specificity): boolean => a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];

/** A complex selector's specificity: `:where` counts nothing, `:is`, `:not` and `:has` their most specific argument. */
export function specificity(selector: string): Specificity {
  const counted: Specificity[] = [];
  const flat = replaceFunctional(selector, (name, inside) => {
    if (name !== 'where') counted.push(inside.split(',').map((each) => specificity(each.trim())).reduce((top, each) => (higher(each, top) ? each : top), [0, 0, 0] as Specificity));
    return ' ';
  }).replace(/\[[^\]]*\]/g, () => {
    counted.push([0, 1, 0]);
    return ' ';
  });
  const ids = (flat.match(/#[\w-]+/g) ?? []).length;
  const classes = (flat.match(/\.[\w-]+/g) ?? []).length + (flat.match(/(^|[^:]):(?!:)[\w-]+/g) ?? []).length;
  const types = (flat.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length + (flat.match(/::[\w-]+/g) ?? []).length;
  return counted.reduce<Specificity>((sum, each) => [sum[0] + each[0], sum[1] + each[1], sum[2] + each[2]], [ids, classes, types]);
}

function matches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    // A pseudo-element, or a selector jsdom cannot read: it draws no box of the element's own.
    return false;
  }
}

/**
 * The value each of `properties` cascades to on `element` from `css`'s rules outside at-rules and from its inline style;
 * `null` for a property nothing sets. Later rules of equal weight win, `!important` over the rest.
 */
export function cascaded(element: HTMLElement, css: postcss.Root, properties: readonly string[]): Record<string, string | null> {
  const wanted = new Set(properties);
  const winners = new Map<string, { value: string; important: boolean; weight: Specificity }>();
  const take = (prop: string, value: string, important: boolean, weight: Specificity): void => {
    const last = winners.get(prop);
    if (!last || (important && !last.important) || (important === last.important && !higher(last.weight, weight))) winners.set(prop, { value, important, weight });
  };
  css.walkRules((rule) => {
    if (rule.parent?.type !== 'root') return;
    const weights = rule.selectors.filter((selector) => matches(element, selector)).map(specificity);
    if (weights.length === 0) return;
    const weight = weights.reduce((top, each) => (higher(each, top) ? each : top));
    rule.each((node) => {
      if (node.type === 'decl' && wanted.has(node.prop)) take(node.prop, node.value, node.important === true, weight);
    });
  });
  for (const prop of properties) {
    const inline = element.style.getPropertyValue(prop);
    if (inline) take(prop, inline, element.style.getPropertyPriority(prop) === 'important', [1000, 0, 0]);
  }
  return Object.fromEntries(properties.map((prop) => [prop, winners.get(prop)?.value ?? null]));
}
