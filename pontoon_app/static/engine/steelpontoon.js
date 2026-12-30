// Steel pontoons, member by member.
//
//   box    welded steel box: longitudinal bending of the hull girder with the compression flange's
//          plate panels at their effective width (AS 4100 Table 5.2, welded plate supported on both
//          edges λey 35), the side plates in shear (Cl 5.11.2, 5.11.5), the deck plate between its
//          stiffeners under the 4.5 kN wheel and 3 kPa (plastic plate strip), and the flat-bar deck
//          stiffeners between transverse frames with the plate as their flange.
//   tubes  steel tube floats (CHS) sharing the module's bending by their own stiffness, and the
//          cross beams between them (cold-formed RHS) carrying the deck to the tubes.
// Corrosion allowance off the outside of every plate; G350 plate (AS/NZS 3678), fy 360 MPa ≤ 12 mm.

import * as C from "./codes.js";
import { steelCHS, steelRHS } from "./members.js";
import { check, fx } from "./check.js";

const fyPlate = (t) => (t <= 12 ? 360 : t <= 20 ? 350 : 340);

/** Box hull girder: effective section moduli for sagging (deck in compression) and hogging (bottom). */
export function boxGirder({ B, D, td, tb, ts, stiff, fy }) {
  const k = Math.sqrt(fy / 250), lep = 30, ley = 35;
  const eff = (t) => { const le = (stiff / t) * k; return le <= ley ? 1 : ley / le; };
  const sect = (bt, bb) => {
    // flanges of effective widths bt (deck) and bb (bottom), two sides; mm
    const parts = [{ A: bt * td, y: D - td / 2, I0: (bt * td ** 3) / 12 }, { A: bb * tb, y: tb / 2, I0: (bb * tb ** 3) / 12 }, { A: 2 * ts * (D - td - tb), y: tb + (D - td - tb) / 2, I0: (2 * ts * (D - td - tb) ** 3) / 12 }];
    const A = parts.reduce((t, p) => t + p.A, 0), yc = parts.reduce((t, p) => t + p.A * p.y, 0) / A;
    const I = parts.reduce((t, p) => t + p.I0 + p.A * (p.y - yc) ** 2, 0);
    return { A, yc, I, Ztop: I / (D - yc), Zbot: I / yc };
  };
  const rd = eff(td), rb = eff(tb);
  const sag = sect(B * rd, B), hog = sect(B, B * rb);
  // compression flange effective; the tension flange gross. Section modulus to the extreme fibre that governs.
  const Zsag = Math.min(sag.Ztop, sag.Zbot), Zhog = Math.min(hog.Ztop, hog.Zbot);
  const lw = ((D - td - tb) / ts) * k;
  const av = lw <= 82 ? 1 : (82 / lw) ** 2;
  return {
    rd, rb, lpd: (stiff / td) * k, lpb: (stiff / tb) * k, lep, ley, Zsag, Zhog, phiM: (0.9 * fy * Math.min(Zsag, Zhog)) / 1e6,
    lw, av, phiV: (0.9 * av * 0.6 * fy * 2 * (D - td - tb) * ts) / 1e3, sag, hog,
  };
}

export function steelPontoonChecks(el, p, sec, Mstar, Vstar, working) {
  const s = { ...p.section, ...(el.sectionOverride || {}) }, P = sec.parts, checks = [], name = el.name, LV = C.deckLive(p);
  const loss = +s.corrosion >= 0 && s.corrosion !== null && s.corrosion !== "" ? +s.corrosion : 1.0;
  const out = { checks };
  if (P.form === "box") {
    const B = P.B * 1000, D = P.D * 1000, td = P.td * 1000 - loss, tb = P.tb * 1000 - loss, ts = P.ts * 1000 - loss;
    const fy = fyPlate(Math.max(td, tb, ts) + loss), stiff = +s.stiffener || 600;
    const g = boxGirder({ B, D, td, tb, ts, stiff, fy });
    out.girder = g;
    checks.push(check(name, "Hull girder bending (steel box)", Mstar, g.phiM, {
      unit: "kN·m", src: "AS 4100 Cl 5.2, Table 5.2 (welded plate, both edges supported: λep 30, λey 35)",
      working: [...working,
        `Plates after ${fx(loss, 1)} mm corrosion: deck ${fx(td, 1)}, bottom ${fx(tb, 1)}, sides ${fx(ts, 1)} mm, G350 fy ${fy} MPa; stiffeners at ${stiff} mm`,
        `Deck panels λe = (b/t)√(fy/250) = ${fx(g.lpd, 1)} → effective ${fx(g.rd * 100, 0)} %; bottom panels ${fx(g.lpb, 1)} → ${fx(g.rb * 100, 0)} %`,
        `Sagging Ze = ${fx(g.Zsag / 1e6, 4)} × 10⁶ mm³, hogging Ze = ${fx(g.Zhog / 1e6, 4)} × 10⁶ mm³ → φMs = 0.9 fy Ze = ${fx(g.phiM, 1)} kN·m`],
    }));
    checks.push(check(name, "Side plates in shear", Vstar, g.phiV, {
      unit: "kN", src: "AS 4100 Cl 5.11.2, 5.11.5 (αv = (82/λw)² for slender webs)",
      working: [`Two sides ${fx(ts, 1)} mm × ${fx(D - td - tb, 0)} mm: λw = ${fx(g.lw, 1)}, αv = ${fx(g.av, 3)} → φVv = ${fx(g.phiV, 1)} kN`],
    }));
    // deck plate between stiffeners: plastic strip, fixed at the stiffeners
    const b = stiff / 1000, q = 1.2 * P.td * 77 + 1.5 * LV.udl; // kPa
    const mq = (q * b * b) / 12, mP = (1.5 * LV.point) / 8; // kN·m per m of strip
    const mCap = (0.9 * fy * td * td) / 4 / 1e3;
    checks.push(check(name, "Deck plate between stiffeners", Math.max(mq, mP), mCap, {
      unit: "kN·m/m", src: "AS 4100 Cl 5.1 (plastic plate strip, fixed at the stiffeners); AS 3962 Cl 4.7.2",
      working: [`Strip ${stiff} mm between stiffeners: (1.2G + 1.5 × 3 kPa) b²/12 = ${fx(mq, 3)}; 1.5 × 4.5 kN over a strip as wide as it is long: P/8 = ${fx(mP, 3)} kN·m/m`, `φ fy t²/4 = 0.9 × ${fy} × ${fx(td, 1)}² / 4 = ${fx(mCap, 3)} kN·m/m`],
    }));
    // deck stiffener: flat bar with the plate (effective width 40 t each side) between transverse frames
    const Lf = +s.frames || 1.5, fb = [[60, 6], [75, 6], [75, 8], [100, 8], [100, 10], [125, 10], [150, 10], [150, 12]];
    let st = null;
    for (const [h, t] of fb) {
      const be = Math.min(stiff, 80 * td), A1 = be * td, A2 = h * t, y1 = td / 2, y2 = td + h / 2;
      const yc = (A1 * y1 + A2 * y2) / (A1 + A2), I = (be * td ** 3) / 12 + A1 * (yc - y1) ** 2 + (t * h ** 3) / 12 + A2 * (y2 - yc) ** 2;
      const Z = I / (td + h - yc), phiM = (0.9 * Math.min(fy, 300) * Z) / 1e6; // flat bar Grade 300
      const M = Math.max(((1.2 * 0.6 + 1.5 * LV.udl) * b * Lf * Lf) / 10, (1.2 * 0.6 * b * Lf * Lf) / 10 + (1.5 * LV.point * Lf) / 6);
      st = { h, t, Z, phiM, M, be };
      if (M <= phiM && (h / t) * Math.sqrt(300 / 250) <= 16) break;
    }
    out.stiffener = st;
    checks.push(check(name, "Deck stiffeners between frames", st.M, st.phiM, {
      unit: "kN·m", src: "AS 4100 Cl 5.1, 5.2 (flat bar with the deck plate as its flange; outstand ≤ 16 √(250/fy))",
      working: [`FB ${st.h} × ${st.t} at ${stiff} mm, continuous over frames ${fx(Lf, 2)} m apart: M* = max((1.2G + 1.5Q) b L²/10, 1.2G b L²/10 + 1.5P L/6) = ${fx(st.M, 3)} kN·m`, `Plate flange ${fx(st.be, 0)} mm: Z = ${fx(st.Z / 1e3, 1)} × 10³ mm³ to the bar tip → φMs = ${fx(st.phiM, 3)} kN·m`],
    }));
    return out;
  }
  // tubes
  const nt = P.nt, d = P.Dt * 1000, t = P.tt * 1000;
  const tube = steelCHS({ d: d - 2 * loss, t: Math.max(1, t - loss), grade: "C350" });
  out.tube = tube;
  checks.push(check(name, "Tube floats: bending", Mstar / nt, tube.phiMs, {
    unit: "kN·m", src: "AS 4100 Cl 5.1, 5.2 (CHS, Table 5.2 λep 50, λey 120)",
    working: [...working, `${nt} tubes Ø${fx(d, 0)} × ${fx(t, 1)} share the module's bending: M*/n = ${fx(Mstar / nt, 2)} kN·m`, `After ${fx(loss, 1)} mm corrosion: λs = ${fx(tube.ls, 1)} (${tube.cls}), φMs = ${fx(tube.phiMs, 1)} kN·m`],
  }));
  checks.push(check(name, "Tube floats: shear", Vstar / nt, tube.phiVv, { unit: "kN", src: "AS 4100 Cl 5.11.4", working: [`V*/n = ${fx(Vstar / nt, 2)} kN; φVv = ${fx(tube.phiVv, 1)} kN`] }));
  // cross beams at 1.5 m between the tubes, overhanging to the deck edges
  const spanIn = nt > 1 ? (P.ys[1] - P.ys[0]) : 0, over = P.B / 2 - (P.ys.at(-1) || 0);
  const sp = 1.5, G0 = 0.6, q = (1.2 * G0 + 1.5 * LV.udl) * sp;
  const M = Math.max((q * spanIn * spanIn) / 8 + 0, (q * over * over) / 2, (1.2 * G0 * sp * spanIn * spanIn) / 8 + (1.5 * LV.point * spanIn) / 4, 1.5 * LV.point * over + (1.2 * G0 * sp * over * over) / 2);
  const list = [...C.STEEL_RHS].sort((a, b) => a[0] * a[1] - b[0] * b[1]);
  const beam = list.map(([h, b, tt]) => ({ s: [h, b, tt], r: steelRHS(h, b, tt) })).find((x) => x.r.phiMx >= M) || { s: list.at(-1), r: steelRHS(...list.at(-1)) };
  out.crossBeam = { ...beam, M, spanIn, over, sp };
  checks.push(check(name, "Cross beams between the tubes", M, beam.r.phiMx, {
    unit: "kN·m", src: "AS 4100 Cl 5.1 (cold-formed RHS, laterally restrained by the deck)",
    working: [`Beams at ${sp} m, ${fx(spanIn, 2)} m between tube centres, ${fx(over, 2)} m overhang: M* = ${fx(M, 3)} kN·m (3 kPa or 4.5 kN, 1.2G + 1.5Q)`, `${beam.r.desc}: φMs = ${fx(beam.r.phiMx, 2)} kN·m`],
  }));
  return out;
}
