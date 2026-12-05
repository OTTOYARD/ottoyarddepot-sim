/**
 * The kinematics of OTTO-TIRE v2's arm (tireCellSpec.ARM): where the flange is for 6 joint angles, and the 6 joint angles
 * that put the flange at a pose. Pure functions; the CAD's joints (cad/otto_cad/robots/tire_cell.py) follow the same
 * chain, and tireArm.test.ts holds the two directions to each other.
 *
 * The arm's frame: origin on J1's axis at the base plate, +y up, +x where the arm points with J1 at 0. A rotation is a
 * 3x3 matrix in row order; its columns are the turned frame's x, y and z axes.
 */
export type V3 = readonly [number, number, number];
export type M3 = readonly number[];

export interface ArmDims { a1: number; d1: number; a2: number; a3: number; d4: number; d6: number }

const mul = (a: M3, b: M3): number[] => {
  const o = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
};
const tr = (a: M3): number[] => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
export const apply = (a: M3, v: V3): [number, number, number] => [
  a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
];
export const rotX = (q: number): number[] => { const c = Math.cos(q), s = Math.sin(q); return [1, 0, 0, 0, c, -s, 0, s, c]; };
export const rotY = (q: number): number[] => { const c = Math.cos(q), s = Math.sin(q); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
export const rotZ = (q: number): number[] => { const c = Math.cos(q), s = Math.sin(q); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
export const matMul = (...ms: M3[]): number[] => ms.reduce((a, b) => mul(a, b)) as number[];

/** The flange for joint angles q (6, rad): its face's centre and the J6 frame's orientation (its x is the tool axis). */
export function armFK(d: ArmDims, q: readonly number[]): { p: [number, number, number]; R: number[] } {
  const th = q[1] + q[2];
  // the wrist centre, in the arm's plane (u forward, v up), then turned by J1
  const u = d.a1 + d.a2 * Math.sin(q[1]) + d.d4 * Math.cos(th) + d.a3 * Math.sin(th);
  const v = d.d1 + d.a2 * Math.cos(q[1]) - d.d4 * Math.sin(th) + d.a3 * Math.cos(th);
  const R = matMul(rotY(q[0]), rotZ(-th), rotX(q[3]), rotZ(-q[4]), rotX(q[5]));
  const c: V3 = [u * Math.cos(q[0]), v, -u * Math.sin(q[0])];
  const ax = apply(R, [1, 0, 0]);
  return { p: [c[0] + d.d6 * ax[0], c[1] + d.d6 * ax[1], c[2] + d.d6 * ax[2]], R };
}

/**
 * The joint angles that put the flange's face centre at p with the J6 frame at R: the arm's elbow up, its wrist not
 * flipped (J5 positive). Null when p is out of reach. J4 and J6 come back in (-pi, pi].
 */
export function armIK(d: ArmDims, p: V3, R: M3): number[] | null {
  const ax = apply(R, [1, 0, 0]);
  const c: V3 = [p[0] - d.d6 * ax[0], p[1] - d.d6 * ax[1], p[2] - d.d6 * ax[2]];
  const q1 = Math.atan2(-c[2], c[0]);
  const r = Math.hypot(c[0], c[2]) - d.a1;
  const h = c[1] - d.d1;
  const L2 = Math.hypot(d.a3, d.d4);
  const gamma = Math.atan2(d.a3, d.d4);
  const D = Math.hypot(r, h);
  const ca = (d.a2 * d.a2 + D * D - L2 * L2) / (2 * d.a2 * D);
  if (!(D > 1e-9) || ca > 1 || ca < -1) return null;
  const q2 = Math.atan2(r, h) - Math.acos(ca);
  const psi = Math.atan2(-(h - d.a2 * Math.cos(q2)), r - d.a2 * Math.sin(q2));
  const q3 = psi + gamma - q2;
  const M = mul(tr(matMul(rotY(q1), rotZ(-(q2 + q3)))), R);
  const sb = Math.hypot(M[3], M[6]);
  const q5 = Math.atan2(sb, M[0]);
  // at the wrist's singular pose (J5 at 0) J4 and J6 turn about one line: J4 stays at 0 and J6 takes the turn
  const q4 = sb < 1e-9 ? 0 : Math.atan2(-M[6], -M[3]);
  const q6 = sb < 1e-9 ? Math.atan2(M[7], M[4]) : Math.atan2(-M[2], M[1]);
  return [q1, q2, q3, q4, q5, q6];
}
