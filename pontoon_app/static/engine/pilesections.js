// More guide piles: steel H-piles (universal columns), fibre-reinforced polymer (FRP) tubes,
// hollow or filled with concrete, and concrete-filled steel tubes (CFST).
//
//   hSection()   AS 4100 Cl 5.2 (section), 5.6.1 (member, lateral-torsional buckling), 5.11 (shear),
//                both axes; corrosion taken off every face
//   frpTube()    FRP tube: φ λ CE on the material strength (ASCE LRFD pre-standard for pultruded FRP,
//                ACI 440.1R environmental factor), local buckling of the wall, strain compatibility
//                with a concrete core when filled
//   cfst()       concrete-filled steel tube: plastic stress distribution (AS/NZS 2327 Section 6 /
//                EN 1994-1-1 Cl 6.7.3.2), effective stiffness EsIs + 0.6 EcIc (EN 1994-1-1 Cl 6.7.3.3)
// N, mm, MPa inside; kN, kN·m out.

import { STEEL, CONCRETE, FRP, H_SECTIONS, H_GRADE } from "./codes.js";
import { chsProps } from "./members.js";

// ------------------------------------------------------------------ H-piles

/** Geometric properties of a hot-rolled I/H section from its plates and root radius. */
export function hProps({ d, bf, tf, tw, r1 = 0 }) {
  const hw = d - 2 * tf;
  const A = 2 * bf * tf + hw * tw + (4 - Math.PI) * r1 * r1;
  const Ix = (bf * d ** 3 - (bf - tw) * hw ** 3) / 12;
  const Iy = (2 * tf * bf ** 3) / 12 + (hw * tw ** 3) / 12;
  const Sx = bf * tf * (d - tf) + (tw * hw * hw) / 4;
  const Sy = (tf * bf * bf) / 2 + (hw * tw * tw) / 4;
  const J = (2 * bf * tf ** 3 + hw * tw ** 3) / 3;
  const Iw = (Iy * (d - tf) ** 2) / 4;
  return { d, bf, tf, tw, r1, hw, A, Ix, Iy, Zx: Ix / (d / 2), Zy: Iy / (bf / 2), Sx, Sy, J, Iw, ry: Math.sqrt(Iy / A) };
}

const heff = (Ze, Z, Zc, ls, lp, ly) => (ls <= lp ? Zc : ls <= ly ? Z + ((ly - ls) / (ly - lp)) * (Zc - Z) : Z * (ly / ls));

/**
 * AS 4100 capacities of an H-pile with `loss` mm of corrosion off every face. Major axis across the
 * arm, minor axis along it. lb: unbraced length (mm) for lateral-torsional buckling about the major axis.
 */
export function hSection(name, { loss = 0, lb = 0 } = {}) {
  const s = H_SECTIONS.find((x) => x.name === name) || H_SECTIONS[0];
  const g0 = hProps(s);
  const c = { d: s.d - 2 * loss, bf: s.bf - 2 * loss, tf: Math.max(1, s.tf - 2 * loss), tw: Math.max(1, s.tw - 2 * loss), r1: s.r1 };
  const g = hProps(c);
  const fy = H_GRADE.fy(s.tf), e = Math.sqrt(fy / 250);
  // Table 5.2: flange outstand (one edge supported, HR), web (both edges, HR)
  const lf = ((c.bf - c.tw) / 2 / c.tf) * e, lw = (g.hw / c.tw) * e;
  const fx = { ls: lf, lp: 9, ly: 16 }, wx = { ls: lw, lp: 82, ly: 115 };
  const govx = fx.ls / fx.ly >= wx.ls / wx.ly ? fx : wx;
  const Zex = heff(null, g.Zx, Math.min(g.Sx, 1.5 * g.Zx), govx.ls, govx.lp, govx.ly);
  // minor axis: flange outstand with the compression at its tip (Table 5.2: HR λep 9, λey 25)
  const Zey = heff(null, g.Zy, Math.min(g.Sy, 1.5 * g.Zy), lf, 9, 25);
  const Msx = (fy * Zex) / 1e6, Msy = (fy * Zey) / 1e6;
  // Cl 5.6.1.1: open section, αm 1.25 (cantilever, Table 5.6.1), le = 2.0 × the unbraced length (Table 5.6.3, tip free)
  let as = 1, Mo = Infinity, le = 0;
  if (lb > 0) {
    le = 2.0 * lb;
    Mo = Math.sqrt(((Math.PI ** 2 * STEEL.E * g.Iy) / le ** 2) * (STEEL.G * g.J + (Math.PI ** 2 * STEEL.E * g.Iw) / le ** 2)) / 1e6;
    as = Math.min(1, 0.6 * (Math.sqrt((Msx / Mo) ** 2 + 3) - Msx / Mo));
  }
  const am = 1.25, phi = STEEL.phi;
  const phiMbx = phi * Math.min(Msx, am * as * Msx), phiMsx = phi * Msx, phiMsy = phi * Msy;
  const phiVx = (phi * 0.6 * fy * c.d * c.tw) / 1e3, phiVy = (phi * 0.6 * fy * 2 * c.bf * c.tf) / 1e3;
  return {
    s, g, g0, fy, lf, lw, Zex, Zey, Msx, Msy, Mo, as, am, le, phiMsx, phiMbx, phiMsy, phiVx, phiVy,
    EIx: (STEEL.E * g0.Ix) / 1e9, EIy: (STEEL.E * g0.Iy) / 1e9, mass: (g0.A / 1e6) * 7.85,
    cls: govx.ls <= govx.lp ? "compact" : govx.ls <= govx.ly ? "non-compact" : "slender",
  };
}

// ------------------------------------------------------------------ FRP tubes

/** FRP tube, outside diameter d, wall t (mm); fill: concrete core f'c (MPa) or 0. */
export function frpTube({ d, t, Ff = FRP.Ff, Fs = FRP.Fs, E = FRP.E, fill = 0, fc = 40 }) {
  const p = chsProps(d, t), R = (d - t) / 2;
  const red = FRP.phi * FRP.lambda;          // resistance and time-effect factors
  const fd = FRP.CE * Ff;                   // design material strength in water
  const sigCr = FRP.buckle * E * t / R;     // local buckling of the wall in bending (knocked-down classical)
  const fb = Math.min(fd, sigCr);
  let Mn, dn = null, how;
  const di = d - 2 * t;
  if (!fill) {
    Mn = (fb * p.Z) / 1e6;
    how = `M = φ λ min(CE Ff, σcr) Z`;
  } else {
    // strain compatibility: FRP linear to its design strain εfd = CE·Ff/E both ways (the core stops wall buckling),
    // concrete core in the AS 3600 rectangular block at εcu = 0.003, no tension in the concrete
    const efd = fd / E, a2 = CONCRETE.alpha2(fc), gm = CONCRETE.gamma(fc), ecu = CONCRETE.ecu;
    const N = 180, ring = [], core = [];
    for (let i = 0; i < N; i++) { const th = ((i + 0.5) / N) * 2 * Math.PI; ring.push({ y: R * Math.cos(th), A: (Math.PI * (d * d - di * di)) / 4 / N }); }
    const ys = 120, dy = di / ys;
    for (let i = 0; i < ys; i++) { const y = -di / 2 + (i + 0.5) * dy; core.push({ y, b: 2 * Math.sqrt(Math.max(0, (di / 2) ** 2 - y * y)) }); }
    const state = (c) => {
      // compression face y = d/2, neutral axis at y = d/2 − c; the limiting strain decides the curvature
      const yN = d / 2 - c, kap = Math.min(ecu / c, efd / Math.max(1e-9, d / 2 - (-d / 2) - c));
      let Nf = 0, M = 0;
      for (const f of ring) { const eps = kap * (f.y - yN), sg = Math.max(-fd, Math.min(fd, E * eps)); Nf += sg * f.A; M += sg * f.A * f.y; }
      const ytop = Math.min(di / 2, d / 2), yb = d / 2 - gm * c;
      for (const q of core) if (q.y > yb && q.y < ytop) { const F = a2 * fc * q.b * dy; Nf += F; M += F * q.y; }
      return { Nf, M, kap };
    };
    let lo = 1, hi = d;
    for (let i = 0; i < 70; i++) { const m = (lo + hi) / 2; if (state(m).Nf > 0) hi = m; else lo = m; }
    dn = (lo + hi) / 2;
    const Mc = state(dn).M / 1e6, Mt = (fd * p.Z) / 1e6; // the core stops the wall buckling inward: the tube alone reaches CE·Ff
    Mn = Math.max(Mc, Mt);
    how = Mc >= Mt
      ? `strain compatibility: FRP to ±${(efd * 100).toFixed(2)} %, core in the rectangular stress block (εcu 0.003), dn = ${dn.toFixed(0)} mm`
      : `the tube alone at CE·Ff = ${fd.toFixed(0)} MPa (the core prevents wall buckling; strain compatibility with an unconfined core, ${Mc.toFixed(0)} kN·m, is lower)`;
  }
  const phiV = (red * FRP.CE * Fs * p.A) / 2 / 1e3; // shear on the wall only: τ = 2V/A
  const Ec = CONCRETE.Ec(fc), Ic = (Math.PI / 64) * di ** 4;
  const EI = (E * p.I + (fill ? 0.5 * Ec * Ic : 0)) / 1e9;
  const mass = (p.A / 1e6) * FRP.density + (fill ? ((Math.PI * di * di) / 4 / 1e6) * 2.5 : 0);
  return { p, R, fd, sigCr, fb, Mn, phiM: fill ? red * Mn : (red * fb * p.Z) / 1e6, phiV, EI, mass, dn, how, red };
}

// ------------------------------------------------------------------ concrete-filled steel tubes

/** CFST: steel CHS d × t (t after corrosion), grade fy, core f'c. Plastic stress distribution. */
export function cfst({ d, t, fy, fc = 40, t0 = t }) {
  const di0 = d + 2 * (t0 - t) - 2 * t0;   // the core keeps its size; the tube loses its outside
  const ps = chsProps(d, t), di = di0, R = d / 2, Ri = di / 2;
  const ac = CONCRETE.cfst; // concrete stress in the plastic block
  const N = 240, ys = Array.from({ length: N }, (_, i) => -R + ((i + 0.5) / N) * 2 * R), dy = (2 * R) / N;
  const width = (y, r) => 2 * Math.sqrt(Math.max(0, r * r - y * y));
  // plastic neutral axis yn: steel above in compression (fy), below in tension (fy); concrete above at ac f'c
  const force = (yn) => {
    let F = 0, M = 0;
    for (const y of ys) {
      const bs = width(y, R) - width(y, Ri), bc = width(y, Ri);
      const sg = y > yn ? 1 : -1;
      const fs = sg * fy * bs * dy, fcF = y > yn ? ac * fc * bc * dy : 0;
      F += fs + fcF; M += (fs + fcF) * y;
    }
    return { F, M };
  };
  let lo = -R, hi = R;
  for (let i = 0; i < 70; i++) { const m = (lo + hi) / 2; if (force(m).F > 0) lo = m; else hi = m; }
  const yn = (lo + hi) / 2, Mpl = force(yn).M / 1e6;
  const Es = STEEL.E, Ec = CONCRETE.Ec(fc), Is = chsProps(d + 2 * (t0 - t), t0).I, Ic = (Math.PI / 64) * di ** 4;
  const EI = (Es * Is + CONCRETE.cfstKe * Ec * Ic) / 1e9;
  const dtLim = 90 * (235 / fy); // EN 1994-1-1 Table 6.3: local buckling ignored below this d/t
  return {
    ps, di, yn, Mpl, phiM: STEEL.phi * Mpl, phiV: (STEEL.phi * 0.36 * fy * ps.A) / 1e3, EI, dt: d / t, dtLim,
    mass: (chsProps(d + 2 * (t0 - t), t0).A / 1e6) * 7.85 + ((Math.PI * di * di) / 4 / 1e6) * 2.5, Ec,
  };
}
