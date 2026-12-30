// Aluminium members and welds to AS/NZS 1664.1 (limit state), which follows the Aluminum
// Association's LRFD specification clause for clause. Alloy 6061-T6 extrusions.
//
// Welding anneals the metal next to the weld (the heat-affected zone, 25 mm each side of the
// weld centreline, AS/NZS 1664.1 Section 7). There the strength drops to the "welded" values
// of Table 3.3(A), Ftyw = 105 MPa against Fty = 240 MPa. Every member here says how it is
// joined and the capacity follows Cl 7.2:
//   welded "none"   no weld on the member (bolted, or clear of any HAZ)
//   welded "ends"   transverse welds only at the ends of the length considered (≤ 0.05 L away):
//                   unwelded buckling stress, capped at the welded yield stress
//   welded "within" welds along the length: welded buckling constants throughout
//
// Units inside: N, mm, MPa. Results in kN and kN·m.

import { ALUMINIUM as A } from "./codes.js";

/**
 * Buckling constants (AS/NZS 1664.1 Tables 3.3(C), 3.3(D)).
 * aged: artificially aged tempers (T5–T9, unwelded 6061-T6); otherwise the non-aged formulas,
 * which Cl 7.2 applies with the welded yield strengths.
 */
export function constants(Fcy, Fsy, E = A.E, aged = true) {
  const k = aged ? { p: 21.7, br: 21.7, s: 21.7 } : { p: 14.5, br: 13.3, s: 14.5 };
  const D = aged ? (B) => (B / 10) * Math.sqrt(B / E) : (B) => (B / 20) * Math.sqrt((6 * B) / E);
  const C = aged ? (B, Dx, f = 0.41) => (f * B) / Dx : (B, Dx) => (2 * B) / (3 * Dx);
  const Bc = Fcy * (1 + Math.sqrt(Fcy / (aged ? 15510 : 6895))), Dc = D(Bc), Cc = C(Bc, Dc);
  const Bp = Fcy * (1 + Math.cbrt(Fcy) / k.p), Dp = D(Bp), Cp = C(Bp, Dp);
  const Bbr = 1.3 * Fcy * (1 + Math.cbrt(Fcy) / k.br), Dbr = D(Bbr), Cbr = aged ? C(Bbr, Dbr, 0.66) : C(Bbr, Dbr);
  const Bs = Fsy * (1 + Math.cbrt(Fsy) / k.s), Ds = D(Bs), Cs = C(Bs, Ds);
  return { aged, Fcy, Fsy, E, Bc, Dc, Cc, Bp, Dp, Cp, Bbr, Dbr, Cbr, Bs, Ds, Cs, k1: aged ? 0.35 : 0.5, k2: aged ? 2.27 : 2.04 };
}

export const UNWELDED = () => constants(A.fty, A.fsy, A.E, A.aged !== false);
export const WELDED = () => constants(A.ftyw, A.fsuw, A.E, false);

/** Cl 3.4.7 column stress (MPa) at slenderness kL/r, with its φcc. */
export function columnStress(kLr, k) {
  const lam = (kLr / Math.PI) * Math.sqrt(k.Fcy / k.E);
  const phi = lam <= 1.2 ? Math.min(A.phiY, 0.14 * lam + 0.75) : A.phiC;
  const Fn = Math.min(k.Fcy, kLr < k.Cc ? k.Bc - k.Dc * kLr : (Math.PI ** 2 * k.E) / (kLr * kLr));
  return { Fn, phi, lam, phiF: phi * Fn };
}

/** Cl 3.4.9 / 3.4.16: flat element supported on both edges, uniform compression (b/t clear). */
export function plateStress(bt, k) {
  const S1 = (k.Bp - k.Fcy) / (1.6 * k.Dp), S2 = (k.k1 * k.Bp) / (1.6 * k.Dp);
  if (bt <= S1) return { phiF: A.phiY * k.Fcy, S1, S2, range: "yield" };
  if (bt < S2) return { phiF: A.phiB * (k.Bp - 1.6 * k.Dp * bt), S1, S2, range: "inelastic" };
  return { phiF: (A.phiB * k.k2 * Math.sqrt(k.Bp * k.E)) / (1.6 * bt), S1, S2, range: "post-buckling" };
}

/** Cl 3.4.18: flat element supported on both edges in bending in its own plane (webs), m = 0.65 (symmetric). */
export function webBendingStress(ht, k, m = 0.65) {
  const S1 = (k.Bbr - 1.3 * k.Fcy) / (m * k.Dbr);
  if (ht <= S1) return { phiF: A.phiY * 1.3 * k.Fcy, S1 };
  return { phiF: A.phiB * Math.max(0, k.Bbr - m * k.Dbr * ht), S1 };
}

/** Cl 3.4.20: shear in flat webs supported on both edges (h/t clear). */
export function shearStress(ht, k) {
  const S1 = (k.Bs - k.Fsy) / (1.25 * k.Ds), S2 = k.Cs / 1.25;
  if (ht <= S1) return { phiF: A.phiV * k.Fsy, S1, S2 };
  if (ht < S2) return { phiF: A.phiV * (k.Bs - 1.25 * k.Ds * ht), S1, S2 };
  return { phiF: (A.phiV * Math.PI ** 2 * k.E) / (1.25 * ht) ** 2, S1, S2 };
}

/** Rectangular hollow section h (depth, bending plane) × b × t, mm. b = h for SHS. */
export function rhsProps(h, b, t) {
  const hi = h - 2 * t, bi = b - 2 * t;
  const A = h * b - hi * bi;
  const Ix = (b * h ** 3 - bi * hi ** 3) / 12, Iy = (h * b ** 3 - hi * bi ** 3) / 12;
  return { h, b, t, A, Ix, Iy, Zx: Ix / (h / 2), Zy: Iy / (b / 2), rx: Math.sqrt(Ix / A), ry: Math.sqrt(Iy / A), J: (2 * t * (b - t) ** 2 * (h - t) ** 2) / (b + h - 2 * t), Aw: 2 * hi * t, Af: 2 * bi * t };
}

/**
 * Capacities of a 6061-T6 RHS/SHS member (kN, kN·m).
 *   le: effective length (mm) for compression about the weaker axis given (ley) and the stronger (lex)
 *   welded: "none" | "ends" | "within" (see the head of this file)
 * Elastic section moduli, no shape factor (Cl 3.4.2 rectangular tubes). Closed sections: no
 * lateral-torsional buckling at these proportions.
 */
export function aluRHS(h, b, t, { lex = 0, ley = 0, welded = "none" } = {}) {
  const g = rhsProps(h, b, t), U = UNWELDED(), W = WELDED();
  const ws = welded !== "none";
  const kMid = welded === "within" ? W : U; // constants for buckling along the length
  // tension (Cl 3.4.1): yield on the gross area, ultimate on the net (no holes: gross); welded: HAZ values (Cl 7.2.1)
  const ft = ws ? Math.min(A.phiY * A.ftyw, A.phiU * A.ftuw) : Math.min(A.phiY * A.fty, (A.phiU * A.ftu) / A.kt);
  // compression: column (Cl 3.4.7) and local buckling of the walls (Cl 3.4.9), lesser of the two
  const col = (le, r) => (le > 0 ? columnStress(le / r, kMid).phiF : A.phiY * kMid.Fcy);
  const bt = Math.max((b - 2 * t) / t, (h - 2 * t) / t);
  const plate = plateStress(bt, kMid).phiF;
  let fc = Math.min(col(lex, g.rx), col(ley, g.ry), plate);
  if (welded === "ends") fc = Math.min(fc, A.phiY * A.ftyw); // Cl 7.2.2: welds at the ends only, capped at the welded yield
  // bending about x (h deep): tension flange, compression flange (Cl 3.4.16), web (Cl 3.4.18)
  const kB = ws ? W : U;
  const fbx = Math.min(ws ? A.phiY * A.ftyw : A.phiY * A.fty, plateStress((b - 2 * t) / t, kB).phiF, webBendingStress((h - 2 * t) / t, kB).phiF);
  const fby = Math.min(ws ? A.phiY * A.ftyw : A.phiY * A.fty, plateStress((h - 2 * t) / t, kB).phiF, webBendingStress((b - 2 * t) / t, kB).phiF);
  // shear (Cl 3.4.20) in the two webs; welded: the HAZ ultimate shear Fsuw with φu
  const fv = Math.min(shearStress((h - 2 * t) / t, U).phiF, ws ? A.phiU * A.fsuw : Infinity);
  const fvy = Math.min(shearStress((b - 2 * t) / t, U).phiF, ws ? A.phiU * A.fsuw : Infinity);
  return {
    ...g, material: "aluminium", welded, mass: (g.A / 1e6) * A.density,
    ft, fc, fbx, fby, fv,
    phiNt: (ft * g.A) / 1e3, phiNc: (fc * g.A) / 1e3,
    phiMx: (fbx * g.Zx) / 1e6, phiMy: (fby * g.Zy) / 1e6,
    phiVx: (fv * g.Aw) / 1e3, phiVy: (fvy * 2 * (b - 2 * t) * t) / 1e3,
    EIx: (A.E * g.Ix) / 1e9, EIy: (A.E * g.Iy) / 1e9,
    Nex: lex > 0 ? (Math.PI ** 2 * A.E * g.Ix) / lex ** 2 / 1e3 : Infinity,
    Ney: ley > 0 ? (Math.PI ** 2 * A.E * g.Iy) / ley ** 2 / 1e3 : Infinity,
    desc: `${h === b ? "SHS" : "RHS"} ${h}${h === b ? "" : ` × ${b}`} × ${t} ${(A.name || "6061-T6").split(" ")[0]}`,
  };
}

/**
 * Fillet weld, aluminium (AS/NZS 1664.1 Cl 7.3). Capacity per mm of weld (kN/mm), the lesser of
 * the filler metal across the throat (Fsw) and the base metal along the fusion face (Fsuw).
 */
export function aluFillet(leg, filler = "5356") {
  const Fsw = A.filler[filler] || A.filler["5356"];
  const throat = leg / Math.SQRT2;
  const metal = (A.phiW * Fsw * throat) / 1e3, base = (A.phiW * A.fsuw * leg) / 1e3;
  return { leg, throat, Fsw, filler, metal, base, perMm: Math.min(metal, base) };
}
