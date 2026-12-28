import { SPAN_SLACK } from './angularSpans';
import { RAY_OFFSET } from './rayPlan';

/** Conservative angular margin around pruned boxes/walls so offset rays and span slack never escape an occluded arc. */
const OCC_SLACK = 2 * SPAN_SLACK + 2 * RAY_OFFSET;
const TWO_PI = 2 * Math.PI;

/** Merged disjoint occluded angular intervals on [−π, π], plus a flat binary min-heap and deferred occlusion events. */
export class OcclusionTracker {
  private occS = new Float64Array(1024);
  private occE = new Float64Array(1024);
  private occN = 0;

  heapDist = new Float64Array(8192);
  heapId = new Int32Array(8192);
  heapN = 0;

  evFrom = new Float64Array(4096);
  evTo = new Float64Array(4096);
  evWraps = new Uint8Array(4096);
  private evN = 0;

  boxFrom = 0;
  boxTo = 0;
  boxWraps = false;

  reset(): void {
    this.occN = 0;
    this.heapN = 0;
    this.evN = 0;
  }

  isFull(): boolean {
    return this.occN === 1 && this.occS[0]! <= -Math.PI && this.occE[0]! >= Math.PI;
  }

  pushNode(dist: number, nodeId: number): void {
    this.heapPush(dist, nodeId);
  }

  pushOcclusion(dist: number, from: number, to: number, wraps: boolean): void {
    const id = this.evN++;
    if (id >= this.evFrom.length) {
      const cap = this.evFrom.length * 2;
      const nf = new Float64Array(cap); nf.set(this.evFrom); this.evFrom = nf;
      const nt = new Float64Array(cap); nt.set(this.evTo); this.evTo = nt;
      const nw = new Uint8Array(cap); nw.set(this.evWraps); this.evWraps = nw;
    }
    this.evFrom[id] = from;
    this.evTo[id] = to;
    this.evWraps[id] = wraps ? 1 : 0;
    this.heapPush(dist, ~id);
  }

  applyEvent(evId: number): void {
    const from = this.evFrom[evId]!, to = this.evTo[evId]!;
    if (this.evWraps[evId] === 0) this.addSingle(from, to);
    else {
      this.addSingle(from, Math.PI);
      this.addSingle(-Math.PI, to);
    }
  }

  /** Whether every bearing in `[from − OCC_SLACK, to + OCC_SLACK]` lies inside one already-occluded arc. */
  coversSpan(from: number, to: number, wraps: boolean): boolean {
    if (this.occN === 0) return false;
    if (this.isFull()) return true;
    const a = from - OCC_SLACK, b = to + OCC_SLACK;
    if (!wraps) {
      if (a < -Math.PI) return this.coversSingle(a + TWO_PI, Math.PI) && this.coversSingle(-Math.PI, b);
      if (b > Math.PI) return this.coversSingle(a, Math.PI) && this.coversSingle(-Math.PI, b - TWO_PI);
      return this.coversSingle(a, b);
    }
    if (a < -Math.PI || b > Math.PI) return false;
    return this.coversSingle(a, Math.PI) && this.coversSingle(-Math.PI, b);
  }

  /** Computes the tight angular silhouette of AABB `[x0, y0, x1, y1]` from `(ox, oy)`; false when origin is inside. */
  computeBoxSpan(ox: number, oy: number, x0: number, y0: number, x1: number, y1: number): boolean {
    if (ox >= x0 && ox <= x1 && oy >= y0 && oy <= y1) return false;
    let ax: number, ay: number, bx: number, by: number;
    if (ox < x0) {
      if (oy < y0) { ax = x0; ay = y1; bx = x1; by = y0; }
      else if (oy > y1) { ax = x1; ay = y1; bx = x0; by = y0; }
      else { ax = x0; ay = y1; bx = x0; by = y0; }
    } else if (ox > x1) {
      if (oy < y0) { ax = x0; ay = y0; bx = x1; by = y1; }
      else if (oy > y1) { ax = x1; ay = y0; bx = x0; by = y1; }
      else { ax = x1; ay = y0; bx = x1; by = y1; }
    } else {
      if (oy < y0) { ax = x0; ay = y0; bx = x1; by = y0; }
      else { ax = x1; ay = y1; bx = x0; by = y1; }
    }
    const a = Math.atan2(ay - oy, ax - ox), b = Math.atan2(by - oy, bx - ox);
    const lo = a < b ? a : b, hi = a < b ? b : a;
    this.boxWraps = hi - lo > Math.PI;
    this.boxFrom = this.boxWraps ? hi : lo;
    this.boxTo = this.boxWraps ? lo : hi;
    return true;
  }

  pop(): number {
    const { heapDist, heapId } = this;
    const top = heapId[0]!;
    const n = --this.heapN;
    if (n > 0) {
      const d = heapDist[n]!, id = heapId[n]!;
      let i = 0;
      for (;;) {
        let l = (i << 1) + 1;
        if (l >= n) break;
        const r = l + 1;
        if (r < n && heapDist[r]! < heapDist[l]!) l = r;
        if (d <= heapDist[l]!) break;
        heapDist[i] = heapDist[l]!;
        heapId[i] = heapId[l]!;
        i = l;
      }
      heapDist[i] = d;
      heapId[i] = id;
    }
    return top;
  }

  private heapPush(d: number, id: number): void {
    if (this.heapN >= this.heapDist.length) {
      const cap = this.heapDist.length * 2;
      const nd = new Float64Array(cap); nd.set(this.heapDist); this.heapDist = nd;
      const ni = new Int32Array(cap); ni.set(this.heapId); this.heapId = ni;
    }
    const { heapDist, heapId } = this;
    let i = this.heapN++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapDist[p]! <= d) break;
      heapDist[i] = heapDist[p]!;
      heapId[i] = heapId[p]!;
      i = p;
    }
    heapDist[i] = d;
    heapId[i] = id;
  }

  private addSingle(a: number, b: number): void {
    if (a >= b) return;
    if (this.occN >= this.occS.length) {
      const cap = this.occS.length * 2;
      const ns = new Float64Array(cap); ns.set(this.occS); this.occS = ns;
      const ne = new Float64Array(cap); ne.set(this.occE); this.occE = ne;
    }
    const { occS, occE } = this;
    let i = 0;
    while (i < this.occN && occE[i]! < a) i++;
    let start = a, end = b, j = i;
    while (j < this.occN && occS[j]! <= end) {
      if (occS[j]! < start) start = occS[j]!;
      if (occE[j]! > end) end = occE[j]!;
      j++;
    }
    const shift = 1 - (j - i);
    if (shift > 0) {
      for (let k = this.occN - 1; k >= j; k--) { occS[k + 1] = occS[k]!; occE[k + 1] = occE[k]!; }
    } else if (shift < 0) {
      for (let k = j; k < this.occN; k++) { occS[k + shift] = occS[k]!; occE[k + shift] = occE[k]!; }
    }
    occS[i] = start;
    occE[i] = end;
    this.occN += shift;
  }

  private coversSingle(a: number, b: number): boolean {
    const { occS, occE } = this;
    let lo = 0, hi = this.occN - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (occS[mid]! <= a) lo = mid + 1;
      else hi = mid - 1;
    }
    return hi >= 0 && occE[hi]! >= b;
  }
}

export function boxMinDist(ox: number, oy: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = ox < x0 ? x0 - ox : ox > x1 ? ox - x1 : 0;
  const dy = oy < y0 ? y0 - oy : oy > y1 ? oy - y1 : 0;
  return Math.sqrt(dx * dx + dy * dy);
}
