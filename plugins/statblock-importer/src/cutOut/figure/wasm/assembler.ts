/**
 * Just enough of a WebAssembly assembler for the kernels beside it (`simdKernels.ts`): functions of
 * integer and 128-bit locals over one imported memory. The kernels are written here instead of being
 * shipped as a binary, so their source is what runs and no compiler is needed to build the plugin.
 */

export type Code = readonly number[];

const I32 = 0x7f;
const V128 = 0x7b;

function unsigned(value: number): number[] {
  const bytes: number[] = [];
  let rest = value >>> 0;
  do {
    const low = rest & 0x7f;
    rest >>>= 7;
    bytes.push(rest ? low | 0x80 : low);
  } while (rest);
  return bytes;
}

function signed(value: number): number[] {
  const bytes: number[] = [];
  let rest = value | 0;
  for (;;) {
    const low = rest & 0x7f;
    rest >>= 7;
    if ((rest === 0 && !(low & 0x40)) || (rest === -1 && low & 0x40)) return [...bytes, low];
    bytes.push(low | 0x80);
  }
}

const vector = (items: readonly Code[]): number[] => [...unsigned(items.length), ...items.flat()];
const section = (id: number, body: Code): number[] => [id, ...unsigned(body.length), ...body];
const text = (value: string): number[] => [...unsigned(value.length), ...Array.from(value, (letter) => letter.charCodeAt(0))];
const simd = (opcode: number): number[] => [0xfd, ...unsigned(opcode)];
/** Alignment hint 0 (none) and a constant offset. */
const at = (offset: number): number[] => [0, ...unsigned(offset)];

export const int = (value: number): Code => [0x41, ...signed(value)];
export const get = (local: number): Code => [0x20, ...unsigned(local)];
export const set = (local: number, value: Code): Code => [...value, 0x21, ...unsigned(local)];
export const plus = (a: Code, b: Code): Code => [...a, ...b, 0x6a];
export const minus = (a: Code, b: Code): Code => [...a, ...b, 0x6b];
export const times = (a: Code, b: Code): Code => [...a, ...b, 0x6c];
export const atLeast = (a: Code, b: Code): Code => [...a, ...b, 0x4e];
export const advance = (local: number, by: Code): Code => set(local, plus(get(local), by));

export const load = (address: Code, offset = 0): Code => [...address, ...simd(0), ...at(offset)];
export const loadSplat = (address: Code, offset = 0): Code => [...address, ...simd(9), ...at(offset)];
export const store = (address: Code, value: Code, offset = 0): Code => [...address, ...value, ...simd(11), ...at(offset)];

function floatBytes(value: number): number[] {
  return Array.from(new Uint8Array(new Float32Array([value]).buffer));
}

const four = (bytes: readonly number[]): number[] => [...bytes, ...bytes, ...bytes, ...bytes];
export const floats = (value: number): Code => [...simd(12), ...four(floatBytes(value))];
export const ints = (value: number): Code => [...simd(12), ...four(Array.from(new Uint8Array(new Int32Array([value]).buffer)))];

const binary = (opcode: number) => (a: Code, b: Code): Code => [...a, ...b, ...simd(opcode)];
const unary = (opcode: number) => (a: Code): Code => [...a, ...simd(opcode)];
export const add = binary(0xe4);
export const sub = binary(0xe5);
export const mul = binary(0xe6);
export const div = binary(0xe7);
export const min = binary(0xe8);
export const max = binary(0xe9);
export const abs = unary(0xe0);
export const sqrt = unary(0xe3);
export const nearest = unary(0x6a);
export const toInts = unary(0xf8);
export const addInts = binary(0xae);
export const shiftLeft = (a: Code, bits: number): Code => [...a, ...int(bits), ...simd(0xab)];
/** The magnitude of `a` with the sign bits of `b`. */
export const withSignOf = (a: Code, b: Code): Code => [...a, ...b, ...floats(-0), ...simd(0x4e), ...simd(0x50)];

/** Runs `body` while `local` is below `end`; `body` moves `local` on. */
export function whileBelow(local: number, end: Code, body: Code): Code {
  return [0x02, 0x40, 0x03, 0x40, ...atLeast(get(local), end), 0x0d, 1, ...body, 0x0c, 0, 0x0b, 0x0b];
}

export interface KernelFunction {
  readonly name: string;
  /** Integer parameters: addresses and counts. */
  readonly parameters: number;
  readonly integers: number;
  readonly vectors: number;
  /** The locals follow each other: parameters, integers, vectors. */
  readonly body: Code;
}

/** A module that exports `functions` and works on the memory imported as `env.memory`. */
export function assemble(functions: readonly KernelFunction[]): Uint8Array<ArrayBuffer> {
  const types = functions.map(({ parameters }) => [0x60, ...vector(Array.from({ length: parameters }, () => [I32])), 0]);
  const bodies = functions.map(({ integers, vectors, body }) => {
    const code = [...vector([[...unsigned(integers), I32], [...unsigned(vectors), V128]]), ...body, 0x0b];
    return [...unsigned(code.length), ...code];
  });
  return new Uint8Array([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, vector(types)),
    ...section(2, vector([[...text('env'), ...text('memory'), 0x02, 0x00, 1]])),
    ...section(3, vector(functions.map((_, index) => unsigned(index)))),
    ...section(7, vector(functions.map(({ name }, index) => [...text(name), 0, ...unsigned(index)]))),
    ...section(10, vector(bodies)),
  ]);
}
