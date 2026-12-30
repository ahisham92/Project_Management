// Rock wedge on two joint sets (Hoek and Bray 1981; Wyllie and Mah 2004): a tetrahedron
// cut by joint planes 1 and 2, the slope face and the upper slope surface, sliding along
// the line where the joints meet, or on one joint alone when the other lifts off.
//
// Frame: x east, y north, z up. A plane given by dip psi and dip direction alpha has
// the upward unit normal n = (sin psi sin alpha, sin psi cos alpha, cos psi).
//
// The wedge's lower vertex O is where the line of intersection daylights in the face;
// H is the vertical height of the wedge, from O to where that line meets the upper surface.
// Water (Hoek and Bray): pressure greatest along the line of intersection, nil along the
// face and the upper surface, so the mean pressure on each joint is a third of the peak
// gw H / 2 times the share of the wedge that is filled. Forces in kN for a wedge of real size.

const D = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => mul(a, 1 / norm(a));

/** Upward unit normal of a plane (dip and dip direction in degrees). */
export function normalOf(dip, dir) {
  const p = dip * D, a = dir * D;
  return [Math.sin(p) * Math.sin(a), Math.sin(p) * Math.cos(a), Math.cos(p)];
}

/** Plunge and trend (degrees) of a direction. */
export function plungeTrend(v) {
  const u = unit(v);
  const s = u[2] > 0 ? mul(u, -1) : u;             // pointing down
  let trend = Math.atan2(s[0], s[1]) / D;
  if (trend < 0) trend += 360;
  return { plunge: Math.asin(-s[2]) / D, trend };
}

/** Where three planes n·x = d meet. */
function meet(n1, d1, n2, d2, n3, d3) {
  const c23 = cross(n2, n3), det = dot(n1, c23);
  if (Math.abs(det) < 1e-9) return null;
  return mul(add(add(mul(c23, d1), mul(cross(n3, n1), d2)), mul(cross(n1, n2), d3)), 1 / det);
}

/**
 * w = {
 *   j1: { dip, dir, c, phi }, j2: { dip, dir, c, phi },   joints (c kPa, phi degrees)
 *   face: { dip, dir }, top: { dip, dir },                slope face and upper surface
 *   H, gamma, gw, water (0..1 share filled), kh (horizontal, along the line's trend),
 *   bolt: { T, plunge, trend } (kN, into the rock), passive (bolt divided by F)
 * }
 * Returns { F, mode, ... } or { F: null, mode, reason } when no wedge can form or slide.
 */
export function wedge(w) {
  const n1 = normalOf(w.j1.dip, w.j1.dir), n2 = normalOf(w.j2.dip, w.j2.dir);
  const n3 = normalOf(w.face.dip, w.face.dir), n4 = normalOf(w.top?.dip || 0, w.top?.dir ?? w.face.dir);
  const gam = w.gamma ?? 26, gw = w.gw ?? 9.81, H = w.H;
  const out = { mode: "none", F: null };
  let li = cross(n1, n2);
  if (norm(li) < 1e-6) return { ...out, reason: "The two joint sets are parallel, so they cannot cut a wedge." };
  li = unit(li);
  if (li[2] > 0) li = mul(li, -1);                 // down the line of intersection
  const pt = plungeTrend(li);
  out.plunge = pt.plunge; out.trend = pt.trend;
  // kinematics (Markland 1972): the line must daylight in the face and dip less steeply
  if (pt.plunge < 0.01) return { ...out, reason: "The line of intersection is horizontal: the wedge cannot slide." };
  if (!(dot(li, n3) > 1e-9)) return { ...out, reason: `The line of intersection (plunge ${pt.plunge.toFixed(1)}° towards ${pt.trend.toFixed(0)}°) is steeper than the face in that direction, so it does not daylight: no wedge can slide out.` };
  // the upper surface must be flatter than the line where it rises into the slope
  const up = mul(li, -1);
  if (!(dot(up, n4) > 1e-9)) return { ...out, reason: "The line of intersection never meets the upper surface." };
  // vertices: O at the origin; A up the line at height H; B on joint 1, C on joint 2
  const O = [0, 0, 0], A = mul(up, H / up[2]);
  const d4 = dot(n4, A);
  const B = meet(n1, 0, n3, 0, n4, d4), C = meet(n2, 0, n3, 0, n4, d4);
  if (!B || !C) return { ...out, reason: "The planes do not close a wedge." };
  // B must lie above joint 2 and C above joint 1, or the joints do not form the wedge's base
  if (!(dot(n2, B) > 1e-9 && dot(n1, C) > 1e-9)) return { ...out, reason: "The joints do not form a wedge under the face with this upper surface (one of them is not under the block)." };
  const V = Math.abs(dot(A, cross(B, C))) / 6;
  const A1 = norm(cross(A, B)) / 2, A2 = norm(cross(A, C)) / 2;
  const W = gam * V;
  const u = (w.water || 0) * gw * H / 2 / 3;          // mean pressure on each joint
  const U1 = u * A1, U2 = u * A2;
  // the applied force (not the joint reactions): weight, earthquake, bolt
  const hdir = unit([li[0], li[1], 0]);
  const quake = mul(hdir, (w.kh || 0) * W);
  let bolt = [0, 0, 0];
  if (w.bolt?.T > 0) {
    const p = (w.bolt.plunge || 0) * D, t = (w.bolt.trend || 0) * D;
    bolt = mul([Math.cos(p) * Math.sin(t), Math.cos(p) * Math.cos(t), -Math.sin(p)], w.bolt.T);
  }
  const Wv = [0, 0, -W];
  Object.assign(out, { V, W, A1, A2, U1, U2, vertices: { O, A, B, C }, H });
  const t1 = Math.tan((w.j1.phi || 0) * D), t2 = Math.tan((w.j2.phi || 0) * D);
  const c1 = w.j1.c || 0, c2 = w.j2.c || 0;
  const solve = (bs) => {
    // effective normal reactions on the joints, N1 n1 + N2 n2 balancing the part of the
    // applied force across the line (with the water pushing on each joint)
    const R = add(add(Wv, quake), mul(bolt, bs));
    const Rp = sub(R, mul(li, dot(R, li)));
    const g = dot(n1, n2), r1 = -dot(Rp, n1), r2 = -dot(Rp, n2), den = 1 - g * g;
    const N1 = (r1 - g * r2) / den - U1, N2 = (r2 - g * r1) / den - U2;
    if (N1 >= 0 && N2 >= 0) {
      const drive = dot(R, li);
      return { mode: "wedge", N1, N2, drive, resist: c1 * A1 + N1 * t1 + c2 * A2 + N2 * t2, R };
    }
    // one joint lifts off: sliding on the other alone, down its own plane
    const single = (n, U, A_, c, t, which) => {
      const N = -dot(R, n) - U;                        // the other joint takes nothing
      if (N < 0) return null;
      const Rt = sub(R, mul(n, dot(R, n)));            // in the plane: R less its normal part
      const nt = norm(Rt);
      return { mode: `plane ${which}`, N, drive: nt, resist: c * A_ + N * t, R };
    };
    let s = null;
    if (N1 < 0 && N2 < 0) return { mode: "lifts off", drive: 1, resist: 0, R };
    if (N2 < 0) s = single(n1, U1, A1, c1, t1, 1);
    else s = single(n2, U2, A2, c2, t2, 2);
    return s || { mode: "lifts off", drive: 1, resist: 0, R };
  };
  let r = solve(1);
  if (w.passive && w.bolt?.T > 0) {
    // bolt force on the resisting side, divided by F like the joints' strength
    let F = r.drive > 0 ? r.resist / r.drive : 10;
    for (let k = 0; k < 50; k++) {
      const r2 = solve(1 / Math.max(F, 1e-3)), F2 = r2.drive > 0 ? r2.resist / r2.drive : 10;
      r = r2;
      if (Math.abs(F2 - F) < 1e-9 * F) break;
      F = F2;
    }
  }
  out.mode = r.mode;
  out.N1 = r.N1 ?? (r.mode === "plane 1" ? r.N : 0);
  out.N2 = r.N2 ?? (r.mode === "plane 2" ? r.N : 0);
  out.drive = r.drive; out.resist = r.resist;
  out.F = r.mode === "lifts off" ? 0 : r.drive > 0 ? r.resist / r.drive : null;
  if (r.drive <= 0) out.reason = "The applied forces push the wedge into the slope: it is stable whatever the strength.";
  return out;
}

/**
 * Hoek and Bray's wedge chart solution, for a dry wedge with friction only:
 * F = A tan(phi1) + B tan(phi2), A = (cos psi1 - cos psi2 cos t) / (sin psi5 sin^2 t),
 * B = (cos psi2 - cos psi1 cos t) / (sin psi5 sin^2 t), t the angle between the normals,
 * psi5 the plunge of the line of intersection. For the verification set.
 */
export function wedgeChart(j1, j2) {
  const n1 = normalOf(j1.dip, j1.dir), n2 = normalOf(j2.dip, j2.dir);
  const ct = dot(n1, n2), st2 = 1 - ct * ct;
  const p5 = plungeTrend(cross(n1, n2)).plunge * D;
  const A = (Math.cos(j1.dip * D) - Math.cos(j2.dip * D) * ct) / (Math.sin(p5) * st2);
  const B = (Math.cos(j2.dip * D) - Math.cos(j1.dip * D) * ct) / (Math.sin(p5) * st2);
  return { A, B, F: A * Math.tan(j1.phi * D) + B * Math.tan(j2.phi * D) };
}
