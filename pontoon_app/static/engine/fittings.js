// Fasteners, pins, welds and rigging: the small parts that join the structure together.
//   bolts and rods     AS 4100 Cl 9.3.2
//   pins and axles     plain shank in double shear (AS 4100 Cl 9.3.2.1) and in bending
//   steel fillet welds AS 4100 Cl 9.7.3.10; aluminium fillet welds in aluminium.js
//   weld groups        elastic line-weld method (force per mm of weld)
//   plates on pins     AS 4100 Cl 9.2.2.4 (bearing and tear-out), Cl 7.2 (net section)
//   shackles           catalogue minimum breaking strength (6 × working load limit)
// Units: kN, mm unless stated.

import * as C from "./codes.js";

/** Threaded rod or bolt, AS 4100 Cl 9.3.2: φNtf = 0.8 As fuf, φVf = 0.8 × 0.62 fuf Ac (threads in the plane). */
export function boltCapacity(d, grade = "A4-70") {
  const g = C.BOLT.grades[grade] || C.BOLT.grades["A4-70"];
  const row = C.BOLT.sizes.find((r) => r[0] === d) || C.BOLT.sizes[2];
  const [, As, Ac] = row;
  return { d, grade, name: g.name, fuf: g.fuf, As, Ac, phiNtf: (C.BOLT.phi * As * g.fuf) / 1e3, phiVf: (C.BOLT.phi * 0.62 * g.fuf * Ac) / 1e3 };
}
/** Smallest rod (from the AS 1275 list) that carries tension N and shear V with the Cl 9.3.2.3 interaction. */
export function sizeRod(N, V, grade) {
  for (const [d] of C.BOLT.sizes) {
    const b = boltCapacity(d, grade);
    const u = (V / b.phiVf) ** 2 + (N / b.phiNtf) ** 2;
    if (u <= 1) return { ...b, u };
  }
  const b = boltCapacity(C.BOLT.sizes[C.BOLT.sizes.length - 1][0], grade);
  return { ...b, u: (V / b.phiVf) ** 2 + (N / b.phiNtf) ** 2 };
}

/**
 * A pin (or axle) of diameter d through a central plate of thickness b between two outer plates of
 * thickness c, gaps g (mm), carrying F (kN). Double shear on the plain shank and bending
 * M = F (b + 2c + 4g) / 8 (load spread over the central plate, reactions over the outer plates).
 */
export function pinCheck(F, d, { b = 20, c = 12, g = 3 } = {}) {
  const P = C.PIN, Ao = (Math.PI * d * d) / 4;
  const phiV = (P.phiV * 0.62 * P.fuf * 2 * Ao) / 1e3;
  const M = (F * (b + 2 * c + 4 * g)) / 8 / 1e3; // kN·m
  const phiM = (P.phiM * P.fy * (d ** 3 / 6)) / 1e6; // plastic modulus of a solid round d³/6
  return { d, F, Ao, phiV, M, phiM, u: Math.max(F / phiV, M / phiM), b, c, g };
}
/** Smallest pin from the list that carries F. */
export function sizePin(F, geom) {
  for (const d of C.PIN.sizes) { const r = pinCheck(F, d, geom); if (r.u <= 1) return r; }
  return pinCheck(F, C.PIN.sizes[C.PIN.sizes.length - 1], geom);
}

/** Steel fillet weld, AS 4100 Cl 9.7.3.10: φvw = φ 0.6 fuw tt kr per mm (kN/mm). */
export function steelFillet(leg) {
  const W = C.STEEL_WELD, tt = leg / Math.SQRT2;
  return { leg, throat: tt, perMm: (W.phi * 0.6 * W.fuw * tt) / 1e3, fuw: W.fuw };
}

/**
 * Force per mm on a rectangular weld all round a hollow section h × b (mm): axial N (kN),
 * moment M about the axis parallel to b (kN·m), shear V along h (kN), carried by the two
 * sides parallel to it. Line-weld properties: Zw = b·h + h²/3, length 2(b + h).
 */
export function boxWeld(h, b, { N = 0, M = 0, V = 0 } = {}) {
  const Zw = b * h + (h * h) / 3, Lw = 2 * (b + h);
  const fn = Math.abs(N) / Lw + Math.abs(M) * 1e3 / Zw, fv = Math.abs(V) / (2 * h);
  return { Zw, Lw, fn, fv, f: Math.hypot(fn, fv) };
}
/**
 * Two parallel fillet lines of length L (mm) each side of a plate (a lug or padeye), loaded at a height
 * e (mm) above them by a force with components along the lines H and normal to them V (kN).
 */
export function lugWeld(L, e, { H = 0, V = 0 } = {}) {
  const fv = Math.abs(H) / (2 * L), fn = Math.abs(V) / (2 * L) + (6 * Math.abs(H) * e) / (2 * L * L);
  return { L, e, fv, fn, f: Math.hypot(fv, fn) };
}

/**
 * A steel plate with a pin hole carrying F along its axis (a padeye, lug or clevis plate):
 * AS 4100 Cl 9.2.2.4 bearing φ3.2 df tp fup and tear-out φ ae tp fup (φ = 0.9), and the net section
 * across the hole Cl 7.2 φ 0.85 kt An fu (kt = 1).
 */
export function plateOnPin(F, { d, t, R, fu = 410 }) {
  const dh = d + 2, ae = R - dh / 2;
  const bearing = (0.9 * 3.2 * d * t * fu) / 1e3;
  const tear = (0.9 * ae * t * fu) / 1e3 * 2;          // two shear planes either side of the hole
  const net = (0.9 * 0.85 * 2 * (R - dh / 2) * t * fu) / 1e3;
  const phi = Math.min(bearing, tear, net);
  return { d, t, R, dh, ae, bearing, tear, net, phi, u: F / phi };
}

/** Shackle for a mooring chain: the smallest whose MBS (6 × WLL), less corrosion of its body, is FOS × T. */
export function sizeShackle(T, fos, loss = 0, chainD = 0) {
  const rows = C.SHACKLE.sizes.map(([wll, body, pin, width]) => {
    const mbs = 6 * wll * 9.80665;                       // kN
    const k = body > loss ? ((body - loss) / body) ** 2 : 0;
    return { wll, body, pin, width, mbs, mbsEnd: mbs * k, fits: !chainD || pin <= C.SHACKLE.endLink * chainD };
  });
  return rows.find((r) => r.mbsEnd >= fos * T && r.fits) || rows[rows.length - 1];
}
