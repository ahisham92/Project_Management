// The frame of a framed pontoon, member by member: two longitudinal stringers (walers) that carry
// the module's bending on the water, cross members (joists) between them under the deck, and the
// deck boards or planks spanning between the joists.
//
//   aluminium   6061-T6 RHS to AS/NZS 1664.1, welded (heat-affected zones where the joists are
//               welded on) or bolted
//   steel       C350L0 RHS to AS 4100, hot-dip galvanised
//   timber      F-grade hardwood to AS 1720.1, bolted
//
// The stringers set the module's stiffness, which sets its bending on the water, so analyse.js
// tries each stringer from the list (lightest first) and keeps the first that passes here.

import * as C from "./codes.js";
import { aluRHS, aluFillet, plateStress, UNWELDED } from "./aluminium.js";
import { steelRHS, timberRect } from "./members.js";
import { steelFillet, boxWeld, boltCapacity } from "./fittings.js";
import { FRAME_KPA, DECK_KPA } from "./model.js";
import { check, fx } from "./check.js";

const areaOf = ([h, b, t]) => (t === undefined ? h * b : h * b - (h - 2 * t) * (b - 2 * t));
const byArea = (list) => [...list].sort((x, y) => areaOf(x) - areaOf(y));

export const FRAME_E = { aluminium: C.ALUMINIUM.E, steel: 200000 };

/** Stringer candidates for a frame material, lightest first. */
export function stringerList(frame) {
  if (frame === "steel") return byArea(C.STEEL_RHS);
  if (frame === "timber") return byArea(C.TIMBER_RECT);
  return byArea(C.ALU_RHS);
}
const jList = (frame) => (frame === "steel" ? byArea([...C.STEEL_SHS, ...C.STEEL_RHS]) : frame === "timber" ? byArea(C.TIMBER_RECT) : byArea([...C.ALU_SHS, ...C.ALU_RHS]));

/** Member capacities for the frame material. joined: "welded" | "bolted"; where: "mid" (clear of welds) | "weld". */
function member(frame, s, { lex = 0, ley = 0, joined = "welded", where = "mid", grade = "F17" } = {}) {
  if (frame === "steel") return steelRHS(s[0], s[1], s[2], { lex, ley });
  if (frame === "timber") return timberRect(s[0], s[1], grade);
  const welded = joined === "bolted" ? "none" : where === "weld" ? "ends" : where === "within" ? "within" : "none";
  return aluRHS(s[0], s[1], s[2], { lex, ley, welded });
}
/** EI of the two stringers of a module (kN·m²) and the second moment (m⁴) for model.js. */
export function stringerEI(frame, s, grade = "F17") {
  const m = member(frame, s, { grade });
  return { EI: 2 * m.EIx, I2: (2 * m.Ix) / 1e12, E: frame === "timber" ? (C.TIMBER.grades[grade] || C.TIMBER.grades.F17).E : FRAME_E[frame] };
}

/**
 * Design of one framed element (walkway module or finger).
 *   el: { name, B, L, sec }   st: structure() result (M*, V* of the module on the water)
 *   extra: { Fb, Mf, zf } berthing force on the waler and, for a finger, its root moment in plan
 */
export function frameDesign(p, el, st, stringer, extra = {}) {
  const s = p.section, frame = s.frame || "aluminium", joined = frame === "timber" ? "bolted" : s.frameJoints || "welded";
  const grade = s.timberGrade || "F17", B = el.B, checks = [], name = el.name;
  const deckType = s.deck || "timber";
  const Gd = (FRAME_KPA[frame] ?? 0.25) + (DECK_KPA[deckType] ?? 0.35) + (+s.sdl || 0); // kPa on the deck structure
  const Q = C.deckLive(p).udl, P = C.deckLive(p).point;
  const mat = { aluminium: "AS/NZS 1664.1", steel: "AS 4100", timber: "AS 1720.1" }[frame];
  // ---- deck boards: the joist spacing is the widest that the deck spans (or as given)
  const deck = (sp) => deckCheck(deckType, sp, Gd, s, p);
  const spacings = +s.joistSpacing > 0 ? [+s.joistSpacing] : [1.2, 1.0, 0.8, 0.6, 0.5, 0.45, 0.4, 0.3];
  const sp = spacings.find((x) => deck(x).u <= 1) ?? spacings.at(-1);
  const dk = deck(sp);
  checks.push(check(name, `Deck ${deckType === "timber" ? "boards" : deckType === "aluminium" ? "planks" : "panels"} between joists`, dk.u, 1, { src: dk.src, working: [`Joists at ${fx(sp, 2)} m${+s.joistSpacing > 0 ? "" : " (the widest the deck spans)"}`, ...dk.working] }));
  // ---- stringers: the module's bending on the water, shared by the two
  const sl = member(frame, stringer, { grade });
  const sW = member(frame, stringer, { joined, where: "within", grade, lex: sp * 1000, ley: sp * 1000 });
  const Ms = st.Mstar / 2, Vs = st.Vstar / 2;
  const uS = Math.max(Ms / sW.phiMx, Vs / sW.phiVx);
  checks.push(check(name, "Frame stringers: bending on the water", uS, 1, {
    src: `${mat}${frame === "aluminium" && joined === "welded" ? " Cl 3.4.2, 3.4.16, 3.4.18, 7.2 (joists welded on along the span)" : ""}; AS 3962 Cl 4.7.2, 4.2(b)`,
    working: [...(st.working || []).slice(0, 4),
      `Two stringers ${sl.desc}: EI = ${fx(2 * sl.EIx, 0)} kN·m² (the stiffness used for the module on the water)`,
      `Each stringer: M* = ${fx(Ms, 2)} kN·m, V* = ${fx(Vs, 2)} kN; φM = ${fx(sW.phiMx, 2)} kN·m${frame === "aluminium" && joined === "welded" ? " with the welded (HAZ) strength, since joists are welded on along the span" : ""}, φV = ${fx(sW.phiVx, 1)} kN → ${fx(uS, 3)}`],
  }));
  // ---- berthing on the waler between joists (minor axis), and the finger's root moment in plan
  if (extra.Fb) {
    const My = (extra.Fb * sp) / 4;
    const uB = My / sW.phiMy;
    checks.push(check(name, "Stringer (waler) under a berthing blow between joists", uB, 1, {
      src: `${mat}; AS 3962 Cl 4.9`, working: [`Berthing force F* = ${fx(extra.Fb, 2)} kN on the waler, span ${fx(sp, 2)} m between joists: M* = F s/4 = ${fx(My, 3)} kN·m about the minor axis; φM = ${fx(sW.phiMy, 2)} kN·m`],
    }));
  }
  if (extra.Mf) {
    const zf = Math.max(0.3, B - stringer[1] / 1000), N = extra.Mf / zf;
    const uN = Math.max(N / sW.phiNc, N / sW.phiNt);
    checks.push(check(name, "Finger stringers: root moment in plan", uN, 1, {
      src: `${mat}; AS 3962 Cl 4.9`, working: [`Root moment in plan M* = ${fx(extra.Mf, 1)} kN·m (berthing on the tip or the moored boat) taken by the two stringers ${fx(zf, 2)} m apart: N* = ±${fx(N, 1)} kN`, `${sW.desc}: φNc (between joists, ${fx(sp, 2)} m) = ${fx(sW.phiNc, 1)} kN, φNt = ${fx(sW.phiNt, 1)} kN`],
      note: "Knee braces or a gusset at the finger root shorten this lever; without them the stringers carry the whole moment.",
    }));
  }
  // ---- joists: span B between the stringers, deck strip sp wide
  const Bj = Math.max(0.3, B - stringer[1] / 1000);
  const Mj = Math.max(((1.2 * Gd + 1.5 * Q) * sp * Bj * Bj) / 8, (1.2 * Gd * sp * Bj * Bj) / 8 + (1.5 * P * Bj) / 4);
  const Vj = Math.max(((1.2 * Gd + 1.5 * Q) * sp * Bj) / 2, (1.2 * Gd * sp * Bj) / 2 + 1.5 * P);
  const joist = jList(frame).find((js) => js[0] <= stringer[0] && joistU(frame, js, Mj, Vj, joined, grade) <= 1) || jList(frame).at(-1);
  const jm = member(frame, joist, { grade }), jw = member(frame, joist, { joined, where: "weld", grade });
  const uJ = joistU(frame, joist, Mj, Vj, joined, grade);
  checks.push(check(name, "Frame joists (cross members)", uJ, 1, {
    src: `${mat}; AS 3962 Cl 4.7.2`,
    working: [`Span ${fx(Bj, 2)} m between stringers, at ${fx(sp, 2)} m: G = ${fx(Gd, 2)} kPa (frame, deck, fittings), Q = ${fx(Q, 1)} kPa or ${fx(P, 1)} kN`, `M* = ${fx(Mj, 3)} kN·m, V* = ${fx(Vj, 2)} kN; ${jm.desc}: φM ${fx(jm.phiMx, 2)} kN·m, φV at the ends ${fx(jw.phiVx, 1)} kN → ${fx(uJ, 3)}`],
  }));
  // ---- joist-to-stringer connection
  let conn;
  if (joined === "welded") {
    const bw = boxWeld(joist[0], joist[1], { V: Vj }), legs = frame === "aluminium" ? [3, 4, 5, 6, 8] : C.STEEL_WELD.legs;
    const fill = (l) => (frame === "aluminium" ? aluFillet(l) : steelFillet(l));
    const wl = legs.map(fill).find((f) => f.perMm >= bw.f) || fill(legs.at(-1));
    conn = { kind: "weld", ...bw, weld: wl };
    checks.push(check(name, "Joist to stringer welds", bw.f, wl.perMm, { unit: "kN/mm", src: frame === "aluminium" ? "AS/NZS 1664.1 Cl 7.3" : C.STEEL_WELD.src, working: [`V* ${fx(Vj, 2)} kN on the two weld sides parallel to it: ${fx(bw.f, 4)} kN/mm ≤ ${wl.leg} mm fillet ${fx(wl.perMm, 4)} kN/mm`] }));
  } else {
    const bolt = boltCapacity(16, p.connections?.grade || "A4-70"), nb = Math.max(2, Math.ceil(Vj / bolt.phiVf));
    conn = { kind: "bolts", bolt, nb };
    checks.push(check(name, "Joist to stringer bolts", Vj, nb * bolt.phiVf, { unit: "kN", src: `${C.BOLT.src}${frame === "timber" ? "; timber joint to AS 1720.1 Section 4 (confirm the joint group factor)" : ""}`, working: [`${nb} × M16 ${bolt.name} through cleats, single shear: ${nb} × ${fx(bolt.phiVf, 1)} kN`] }));
  }
  // ---- self-weight against the allowance used for flotation
  const dens = frame === "timber" ? 1100 : frame === "steel" ? 7850 : C.ALUMINIUM.density;
  const kgPerM = (2 * areaOf(stringer) + (areaOf(joist) * Bj) / sp) / 1e6 * dens;
  const kPa = (kgPerM * 9.80665) / 1000 / B, allow = FRAME_KPA[frame] ?? 0.25;
  checks.push(check(name, "Frame weight within the allowance used for flotation", kPa, allow, { unit: "kPa", src: "model.js FRAME_KPA (flotation and stability use this)", working: [`Stringers and joists ${fx(kgPerM, 1)} kg/m over ${fx(B, 2)} m = ${fx(kPa, 3)} kPa; allowance ${allow} kPa`] }));
  return { frame, joined, stringer, stringerDesc: sl.desc, joist, joistDesc: jm.desc, spacing: sp, deck: dk, conn, kPa, checks, Ms, Mj, EI: 2 * sl.EIx, u: Math.max(uS, uJ) };
}

function joistU(frame, js, M, V, joined, grade) {
  const mid = member(frame, js, { grade }), end = member(frame, js, { joined, where: "weld", grade });
  return Math.max(M / mid.phiMx, V / end.phiVx);
}

/** Deck spanning sp between joists, one board or plank taking the 4.5 kN point load. */
function deckCheck(type, sp, Gd, s, p) {
  const P = C.deckLive(p).point, Q = C.deckLive(p).udl;
  if (type === "timber") {
    const d = +s.boardT || 45, b = +s.boardW || 140, tb = timberRect(d, b, s.timberGrade || "F17");
    const bm = b / 1000, M = Math.max((1.2 * 0.35 * bm * sp * sp) / 8 + (1.5 * P * sp) / 4, ((1.2 * 0.35 + 1.5 * Q) * bm * sp * sp) / 8);
    const dl = (P * sp ** 3) / (48 * tb.EIx), lim = sp / 300;
    return { u: Math.max(M / tb.phiMx, dl / lim), M, src: "AS 1720.1 Cl 3.2.1 (k1 = 0.94); deflection span/300", working: [`Board ${b} × ${d} ${s.timberGrade || "F17"} laid flat: φM ${fx(tb.phiMx, 3)} kN·m; M* = 1.5 P s/4 (+ dead) = ${fx(M, 3)} kN·m`, `Deflection under ${P} kN: ${fx(dl * 1000, 2)} mm ≤ s/300 = ${fx(lim * 1000, 2)} mm`] };
  }
  if (type === "aluminium") {
    const d = 40, ts = 3, pitch = 50, bp = 200, U = UNWELDED();
    const I = 2 * bp * ts * ((d - ts) / 2) ** 2, Z = I / (d / 2);
    const f = Math.min(C.ALUMINIUM.phiY * C.ALUMINIUM.fty, plateStress((pitch - ts) / ts, U).phiF), phiM = (f * Z) / 1e6;
    const M = (1.5 * P * sp) / 4 + (1.2 * 0.15 * 0.2 * sp * sp) / 8, dl = (P * 1e3 * (sp * 1000) ** 3) / (48 * C.ALUMINIUM.E * I) / 1000, lim = sp / 300;
    return { u: Math.max(M / phiM, dl / lim), M, src: "AS/NZS 1664.1 Cl 3.4.2, 3.4.16; deflection span/300", working: [`Extruded plank 40 mm, 3 mm skins, 200 mm wide: φM ${fx(phiM, 3)} kN·m; M* ${fx(M, 3)} kN·m; deflection ${fx(dl * 1000, 2)} mm ≤ ${fx(lim * 1000, 2)} mm`] };
  }
  if (type === "concrete") {
    // precast deck panel 75 mm, SL72 mesh at mid-depth: one-way slab, point load spread over 0.6 m
    const t = 75, d = t / 2, As = 179, fc = 40, a2 = C.CONCRETE.alpha2(fc), g = C.CONCRETE.gamma(fc);
    const be = 600, Ts = (As * be / 1000) * 500, dn = Ts / (a2 * fc * be * g);
    const phiM = (0.8 * Ts * (d - (g * dn) / 2)) / 1e6;
    const M = (1.5 * P * sp) / 4 + ((1.2 * 1.8 + 1.5 * Q) * 0.6 * sp * sp) / 8;
    return { u: M / phiM, M, src: "AS 3600 Cl 8.1 (one-way panel, φ = 0.8)", working: [`Precast panel ${t} mm, SL72 at mid-depth, ${be} mm effective width under the point load: φMu ${fx(phiM, 3)} kN·m; M* ${fx(M, 3)} kN·m`] };
  }
  // composite boards: the supplier's rated span for a 4.5 kN point load
  const span = +s.deckSpan || 0.45;
  return { u: sp / span, M: null, src: "Supplier's rated span for AS 3962 Cl 4.7.2 (4.5 kN point, 3 kPa)", working: [`Composite boards rated to span ${fx(span, 2)} m (enter the supplier's figure)`] };
}
