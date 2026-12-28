import { NAPAS_FLOW } from '@lms/mocks';
import * as THREE from 'three';
import { frameCamera, type FramedBox } from './flow-framing';

/** A plinth, its model and a name about as wide as the longest NAPAS one. */
const boxes: readonly FramedBox[] = NAPAS_FLOW.objects.map((o) => ({
  x: o.x,
  z: o.z,
  half: 0.95,
  labelY: 2.2,
  labelWidth: 4.4,
  labelHeight: 0.8,
}));

function projected(aspect: number, framed: readonly FramedBox[]) {
  const camera = new THREE.PerspectiveCamera(32, aspect, 0.1, 400);
  const target = new THREE.Vector3();
  frameCamera(camera, target, framed);
  camera.updateMatrixWorld();
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const points = framed.flatMap((b) => [
    ...[-1, 1].flatMap((i) =>
      [-1, 1].map(
        (j) => new THREE.Vector3(b.x + i * b.half, 0, b.z + j * b.half),
      ),
    ),
    ...[-0.5, 0.5].map((i) =>
      new THREE.Vector3(b.x, b.labelY, b.z)
        .addScaledVector(right, i * b.labelWidth)
        .addScaledVector(up, b.labelHeight),
    ),
  ]);
  return { camera, target, at: points.map((p) => p.project(camera)) };
}

describe('frameCamera', () => {
  // The scene at 1440, 1024 and 375 px, and a tall narrow one.
  it.each([1.9, 1.2, 1.05, 0.6])(
    'keeps every plinth and name of the NAPAS flow inside at aspect %f',
    (aspect) => {
      const { at } = projected(aspect, boxes);
      const xs = at.map((p) => Math.abs(p.x));
      const ys = at.map((p) => Math.abs(p.y));
      expect(Math.max(...xs, ...ys)).toBeLessThan(1);
      // It also fills the frame in one direction instead of standing far away.
      expect(Math.max(...xs, ...ys)).toBeGreaterThan(0.85);
    },
  );

  it('does not press the camera against a single Đối tượng', () => {
    const { camera, target } = projected(1.5, boxes.slice(0, 1));
    expect(camera.position.distanceTo(target)).toBeGreaterThan(12);
    expect(target.y).toBeCloseTo(0);
  });

  it('frames an empty floor', () => {
    const { camera } = projected(1.5, []);
    expect(camera.position.length()).toBeGreaterThan(12);
  });
});
