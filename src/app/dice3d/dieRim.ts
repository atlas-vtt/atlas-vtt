import * as THREE from 'three';
import type { DieSides } from './dieGeometry';
import { insetFaces, smoothstep } from './dieLanding';
import { LANDED_AT } from './dieTour';
import type { DieAnim, DieImpact } from './dieMotion';
import type { Vec3 } from './vectorMath';

/** The tour is folded on the floor. The actual rim is the four planes through
 * the lens and the screen edges, and moves relative to an airborne die. */
export class DieRim {
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly inverse = new THREE.Quaternion();
  private readonly local = new THREE.Vector3();
  private readonly contact = new THREE.Vector3();

  fit(camera: THREE.Camera): void {
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  place(mesh: THREE.Mesh, die: DieAnim, sides: DieSides): void {
    const hit = die.impact?.kind === 'wall' ? die.impact : null;
    if (!hit && (die.phase === 'rest' || die.delay > 0 || die.t >= die.tour.duration * LANDED_AT)) return;
    // The camera tilts only about X. Depth sets the visible width at this point.
    this.align(mesh, die, sides, 'z', hit?.normal[2] || hit?.preceding?.normal[2]);
    this.align(mesh, die, sides, 'x', hit?.normal[0] || hit?.preceding?.normal[0]);
  }

  point(mesh: THREE.Mesh, sides: DieSides, hit: DieImpact): Vec3 {
    const axis = hit.normal[0] ? 'x' : 'z';
    const plane = this.plane(axis, hit.normal[0] || hit.normal[2]);
    this.support(mesh, sides, plane);
    const { x, y, z } = this.contact.multiplyScalar(mesh.scale.x).add(mesh.position);
    return [x, y, z];
  }

  private plane(axis: 'x' | 'z', inward: number): THREE.Plane {
    const [right, left, bottom, top] = this.frustum.planes;
    if (axis === 'x') return inward > 0 ? left! : right!;
    return inward > 0 ? top! : bottom!;
  }

  /** Furthest bevel in the direction of the wall, measured in die space. */
  private support(mesh: THREE.Mesh, sides: DieSides, plane: THREE.Plane): number {
    const n = this.local.copy(plane.normal).applyQuaternion(this.inverse.copy(mesh.quaternion).invert());
    let distance = Infinity;
    for (const face of insetFaces(sides)) {
      for (const v of face) {
        const d = n.x * v[0] + n.y * v[1] + n.z * v[2];
        if (d >= distance) continue;
        distance = d;
        this.contact.set(v[0], v[1], v[2]);
      }
    }
    this.contact.applyQuaternion(mesh.quaternion);
    return -distance * mesh.scale.x;
  }

  private align(mesh: THREE.Mesh, die: DieAnim, sides: DieSides, axis: 'x' | 'z', hit: number | undefined): void {
    const p = mesh.position;
    const home = axis === 'x' ? die.home[0] : die.home[1];
    const sign = hit ? -hit : Math.sign(p[axis] - home);
    if (!sign) return;
    const wall = axis === 'x' ? die.tour.wallX : die.tour.wallZ;
    const remaining = wall - sign * p[axis];
    const plane = this.plane(axis, -sign);
    const depth = plane.distanceToPoint(p);
    const reach = Math.abs(plane.normal[axis]);
    // A crossing can fall between frames. Show contact once, even if the
    // simulated centre is already on its way back on the impact frame.
    if (hit) {
      p[axis] += sign * (depth - this.support(mesh, sides, plane)) / reach;
      return;
    }
    const progress = 1 - remaining / Math.max(0.001, wall - sign * home);
    if (progress <= 0 && depth >= die.radius) return;
    // Keep changes of silhouette local to the approach, or a tumbling cube
    // would weave from side to side all the way across the sheet.
    const blend = smoothstep(1 - remaining / die.radius);
    const radius = blend > 0 ? die.radius + (this.support(mesh, sides, plane) - die.radius) * blend : die.radius;
    const clearance = (depth - radius) / reach;
    p[axis] += sign * Math.min(clearance, (clearance - remaining) * smoothstep(progress));
  }
}
