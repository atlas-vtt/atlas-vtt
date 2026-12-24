import * as THREE from 'three';
import { expect, it } from 'vitest';
import { DIE_BODIES } from '../../../src/app/dice3d/diceScene';
import { dieGeometry, lyingHeight, restingQuaternion } from '../../../src/app/dice3d/dieGeometry';
import { insetFaces } from '../../../src/app/dice3d/dieLanding';
import { makeDie, stepDie } from '../../../src/app/dice3d/dieMotion';
import { DieRim } from '../../../src/app/dice3d/dieRim';
import { StageCamera } from '../../../src/app/dice3d/stageCamera';
import { beginThrow } from '../../../src/app/dice3d/throwChain';
import { throwRandom } from '../../../src/app/dice3d/throwSeed';

it.each(DIE_BODIES)('the visible d%i bevel and spark origin reach the panel together', (sides) => {
  const mesh = new THREE.Mesh();
  const rim = new DieRim();
  const view = new StageCamera();
  const g = dieGeometry(sides);
  const corners = insetFaces(sides).flat();
  const point = new THREE.Vector3();
  const edges = new Set<string>();
  let furthest = 0;
  let gap = 0;
  for (const [aspect, speed, fps] of [[0.78, 1, 60], [1.12, 2, 30], [1.3, 1, 120]] as const) {
    view.setAspect(aspect);
    view.fit(0.5);
    for (let n = 0; n < 4; n++) {
      const rng = (i: number) => throwRandom('edge-' + n, i);
      const die = n % 2 === 0
        ? makeDie(rng(-1), [0, 0], 0.92, view.stage(), lyingHeight(g))
        : makeDie(rng(-1), [-0.71, 0.62], 0.56, view.stage(), lyingHeight(g));
      beginThrow([die], [{ sides, role: 'plain' }], [restingQuaternion(g, n % sides, 0.12)], rng, speed === 2 ? 3 : Infinity, speed);
      const step = rng(1000);
      for (let frame = 0; frame < 300 && die.phase === 'throw'; frame++) {
        stepDie(die, speed / fps, step);
        const hit = die.impact?.kind === 'wall' ? die.impact : null;
        view.place(hit, 1 / fps);
        rim.fit(view.camera);
        mesh.position.set(...die.p);
        mesh.quaternion.copy(die.q);
        mesh.scale.setScalar(die.radius);
        rim.place(mesh, die, sides);
        mesh.updateMatrix();
        for (const v of corners) {
          point.set(...v).applyMatrix4(mesh.matrix).project(view.camera);
          furthest = Math.max(furthest, Math.abs(point.x), Math.abs(point.y));
        }
        for (const contact of [hit, hit?.preceding]) {
          if (!contact) continue;
          edges.add(contact.normal.join());
          point.set(...rim.point(mesh, sides, contact)).project(view.camera);
          gap = Math.max(gap, Math.abs(1 + point.x * contact.normal[0] - point.y * contact.normal[2]));
        }
      }
      expect(mesh.position.toArray()).toEqual(die.p);
    }
  }
  expect(edges.size).toBe(4);
  expect(furthest).toBeLessThan(1.00001);
  expect(gap).toBeLessThan(0.00001);
});
