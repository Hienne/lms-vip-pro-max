import * as THREE from 'three';

/** What of one Đối tượng must stay in the frame: its plinth on the floor and the name above it. */
export interface FramedBox {
  readonly x: number;
  readonly z: number;
  /** Half the width of the plinth. */
  readonly half: number;
  /** The height the name stands at; its size faces the camera. */
  readonly labelY: number;
  readonly labelWidth: number;
  readonly labelHeight: number;
}

/** The isometric angle every flow opens at. */
const AWAY = new THREE.Vector3(1, 1.05, 1.2).normalize();
/** The part of the frame the flow may fill, so nothing touches the edge. */
const FILL = 0.92;
/** One or two Đối tượng are not pressed against the glass. */
const MIN_DISTANCE = 13;

/**
 * Puts the camera at the nearest point, on the isometric angle, from which every plinth and name is
 * inside the frame, whatever its shape. `target` becomes the floor point the camera looks at.
 *
 * With the angle fixed, each point `p` gives two planes per axis:
 * `|p.x - camera.x| <= (camera.z - p.z) * tan` in the camera's own axes. The tightest pair of planes
 * meets at the camera position for that axis, and the farther of the two axes decides the depth.
 */
export function frameCamera(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  boxes: readonly FramedBox[],
): void {
  camera.position.copy(AWAY);
  camera.lookAt(0, 0, 0);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);

  const points = boxes.flatMap((b) => {
    const name = new THREE.Vector3(b.x, b.labelY, b.z).addScaledVector(
      up,
      b.labelHeight,
    );
    return [
      new THREE.Vector3(b.x - b.half, 0, b.z - b.half),
      new THREE.Vector3(b.x + b.half, 0, b.z - b.half),
      new THREE.Vector3(b.x - b.half, 0, b.z + b.half),
      new THREE.Vector3(b.x + b.half, 0, b.z + b.half),
      name.clone().addScaledVector(right, -b.labelWidth / 2),
      name.clone().addScaledVector(right, b.labelWidth / 2),
    ];
  });
  if (!points.length) points.push(new THREE.Vector3());

  const tanY = Math.tan(((camera.fov / 2) * Math.PI) / 180) * FILL;
  const fitAxis = (axis: THREE.Vector3, tan: number) => {
    const high = Math.max(
      ...points.map((p) => p.dot(axis) + p.dot(AWAY) * tan),
    );
    const low = Math.min(...points.map((p) => p.dot(axis) - p.dot(AWAY) * tan));
    return { center: (high + low) / 2, depth: (high - low) / 2 / tan };
  };
  const x = fitAxis(right, tanY * camera.aspect);
  const y = fitAxis(up, tanY);

  camera.position
    .set(0, 0, 0)
    .addScaledVector(right, x.center)
    .addScaledVector(up, y.center)
    .addScaledVector(AWAY, Math.max(x.depth, y.depth));
  const distance = camera.position.y / AWAY.y;
  target.copy(camera.position).addScaledVector(AWAY, -distance);
  if (distance < MIN_DISTANCE)
    camera.position.copy(target).addScaledVector(AWAY, MIN_DISTANCE);
}
