import path from 'node:path';
import ts from 'typescript';

const API_DIR = 'src/app/api';

function parse(text: string): ts.SourceFile {
  return ts.createSourceFile('api.d.ts', text, ts.ScriptTarget.Latest, true);
}

const isDeclaration = (node: ts.Statement): node is ts.InterfaceDeclaration | ts.TypeAliasDeclaration =>
  ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);

/** Writes a method as the function property it is: TypeScript holds the parameters of those to account, a method's not. */
const methodsAsProperties: ts.TransformerFactory<ts.SourceFile> = (context) => {
  const { factory } = context;
  const visit = (node: ts.Node): ts.Node => {
    const inner = ts.visitEachChild(node, visit, context);
    if (!ts.isMethodSignature(inner)) return inner;
    const type = factory.createFunctionTypeNode(inner.typeParameters, inner.parameters, inner.type!);
    return factory.createPropertySignature(inner.modifiers, inner.name, inner.questionToken, type);
  };
  return (source) => ts.visitEachChild(source, visit, context);
};

/**
 * The types of the plugin API as one module without comments: `apiTypes.ts` and what it passes on with `export type *`.
 * `read` gives a file of the repository.
 */
export function pluginApiTypes(read: (file: string) => string): string {
  const entry = read(`${API_DIR}/apiTypes.ts`);
  const files = [entry, ...[...entry.matchAll(/^export type \* from '\.\/(\w+)';$/gm)].map(([, name]) => read(`${API_DIR}/${name}.ts`))];
  const printer = ts.createPrinter({ removeComments: true });
  const written = files.flatMap((text) => {
    const { transformed: [source] } = ts.transform(parse(text), [methodsAsProperties]);
    return source!.statements.filter(isDeclaration).map((node) => printer.printNode(ts.EmitHint.Unspecified, node, source!));
  });
  const obsidian = new Set(files.flatMap((text) => /^import type \{ (.+) \} from 'obsidian';$/m.exec(text)?.[1]!.split(', ') ?? []));
  const head = obsidian.size > 0 ? `import type { ${[...obsidian].sort().join(', ')} } from 'obsidian';\n\n` : '';
  return `${head}${written.join('\n')}\n`;
}

/**
 * What `released` offers and `now` does not, by its path from the API: properties, and arguments of calls. Assignability
 * alone lets these pass, since an optional setting nothing reads any more, or an argument no longer taken, still fits.
 */
function gone(checker: ts.TypeChecker, released: ts.Type, now: ts.Type): string[] {
  const lost: string[] = [];
  const numbers = new Map<ts.Type, number>();
  const numberOf = (type: ts.Type): number => numbers.get(type) ?? numbers.set(type, numbers.size).size - 1;
  // Types name each other in circles: each pair is compared once.
  const compared = new Set<string>();
  const parts = (types: readonly ts.Type[]): ts.Type[] => types.flatMap((type) => (type.isUnion() ? parts(type.types) : [type]));
  // A type of the DOM's or Obsidian's is the same on both sides.
  const isOwn = (type: ts.Type): boolean => type.symbol?.declarations?.some((each) => each.getSourceFile().fileName.endsWith('/released.ts')) ?? false;
  const typeOf = (symbol: ts.Symbol): ts.Type => checker.getTypeOfSymbol(symbol);
  const argumentsOf = (types: readonly ts.Type[]): ts.Type[][] => types.filter((type) => checker.getIndexInfosOfType(type).length > 0 || type.symbol?.name === 'Promise')
    .map((type) => [...checker.getTypeArguments(type as ts.TypeReference)]);

  /** `was` and `is` are the alternatives a value has at this place: one type, or a union's. */
  const walk = (was: readonly ts.Type[], is: readonly ts.Type[], at: string): void => {
    const [before, after] = [parts(was), parts(is)];
    const pair = [before, after].map((types) => types.map(numberOf).join()).join(':');
    if (compared.has(pair)) return;
    compared.add(pair);
    const own = before.filter(isOwn);
    for (const name of new Set(own.flatMap((type) => type.getProperties().map((each) => each.name)))) {
      const kept = after.flatMap((type) => type.getProperty(name) ?? []);
      if (kept.length === 0) lost.push(`${at}.${name} is gone`);
      else walk(own.flatMap((type) => type.getProperty(name) ?? []).map(typeOf), kept.map(typeOf), `${at}.${name}`);
    }
    const [calls, callsNow] = [own, after].map((types) => types.flatMap((type) => type.getCallSignatures()));
    const parameters = (signatures: readonly ts.Signature[], index: number): ts.Symbol[] => signatures.flatMap((each) => each.parameters[index] ?? []);
    for (let index = 0; parameters(calls!, index).length > 0; index += 1) {
      const [parameter] = parameters(calls!, index);
      const kept = parameters(callsNow!, index);
      if (kept.length === 0) lost.push(`${at}(${parameter!.name}) is gone`);
      else walk(parameters(calls!, index).map(typeOf), kept.map(typeOf), `${at}(${parameter!.name})`);
    }
    if (calls!.length > 0) walk(calls!.map((each) => each.getReturnType()), callsNow!.map((each) => each.getReturnType()), `${at}()`);
    const [held, heldNow] = [argumentsOf(before), argumentsOf(after)];
    if (held.length > 0) walk(held.flat(), heldNow.flat(), at);
  };
  walk([released], [now], 'AtlasApi');
  return lost;
}

const OPTIONS: ts.CompilerOptions = {
  strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'], types: [], skipLibCheck: true,
};

/**
 * What a plugin written against the API `released` loses with the API `now`, both as `pluginApiTypes` writes them: a
 * property or an argument gone, or a type an older call or answer no longer fits. Empty where everything still works.
 */
export function lostSince(released: string, now: string): string[] {
  const dir = path.resolve('tests/fixtures/pluginApi');
  const files = new Map([
    [path.join(dir, 'released.ts'), released],
    [path.join(dir, 'now.ts'), now],
    [path.join(dir, 'plugin.ts'), `import type { AtlasApi as Released } from './released';\nimport type { AtlasApi as Now } from './now';\nexport const plugin = (api: Now): Released => api;\nexport declare const released: Released;\nexport declare const now: Now;\n`],
  ]);
  const host = ts.createCompilerHost(OPTIONS);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (name) => files.has(name) || fileExists(name);
  host.readFile = (name) => files.get(name) ?? readFile(name);
  host.getSourceFile = (name, target, ...rest) => {
    const text = files.get(name);
    return text === undefined ? getSourceFile(name, target, ...rest) : ts.createSourceFile(name, text, target, true);
  };
  const program = ts.createProgram([...files.keys()], OPTIONS, host);
  const misfits = ts.getPreEmitDiagnostics(program).map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, '\n'));
  const checker = program.getTypeChecker();
  const plugin = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(path.join(dir, 'plugin.ts'))!)!);
  const api = (name: string): ts.Type => checker.getTypeOfSymbol(plugin.find((each) => each.name === name)!);
  return [...gone(checker, api('released'), api('now')), ...misfits];
}
