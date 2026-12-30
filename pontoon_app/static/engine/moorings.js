// Two more ways to hold a pontoon in place, besides guide piles and chains:
//
//   elasticDesign  elastic mooring lines: taut lines with rubber or composite elements from the
//                  pontoon to anchors, crossed under the walkway at each mooring point. The tide is
//                  taken up by stretching the elements; storms add to it. Each pair is solved
//                  exactly (both lines, the leeward one relaxing, never below zero).
//   armsDesign     hinged mooring arms (struts) to a quay wall: two arms in a V at each mooring
//                  point, pinned on horizontal axes at the quay and at the pontoon, so the pontoon
//                  rises and falls while the arms hold it in plan.
//
// Both return checks in the shape of analyse.js and the sway stiffness for the motion tab.

import * as C from "./codes.js";
import { G, waterplane } from "./hydro.js";
import { steelCHS } from "./members.js";
import { sizePin, sizeRod, sizeShackle } from "./fittings.js";
import { anchorDesign } from "./anchors.js";
import { check, fx } from "./check.js";

const deg = (r) => (r * 180) / Math.PI, rad = (d) => (d * Math.PI) / 180;

/** Elastic lines. */
export function elasticDesign(p, lay, floats, loads, levels, gw, sls = []) {
  const given = +p.mooring.spacing || 12;
  const slopes = +p.mooring.slope > 0 ? [+p.mooring.slope] : [35, 30, 25, 20, 15];
  const spacings = [given];
  if (p.mooring.autoSpacing !== false) for (let sp = Math.ceil(given) - 1; sp >= 4; sp--) spacings.push(sp);
  let best = null;
  for (const sp of spacings) {
    for (const sl of slopes) {
      const q = { ...elasticAt(p, lay, floats, loads, levels, gw, sls, sp, sl), autoSlope: slopes.length > 1 };
      if (sp !== given) Object.assign(q, { spacingClosed: true, spacingGiven: given });
      if (q.score <= 1) return q;
      if (!best || q.score < best.score) best = q;
    }
  }
  return best;
}

function elasticAt(p, lay, floats, loads, levels, gw, sls, spacing, slope) {
  const m = { ...p.mooring, spacing, slope }, E = C.ELASTIC, checks = [], life = +p.site.life || 25;
  const n = Math.max(2, Math.ceil(lay.walkLen / Math.max(2, +m.spacing || 12)) + 1);
  const T0 = floats.walkway.ini.T, bed = +p.site.seabed;
  const alpha = rad(+m.angle || 45);
  const beta = rad(+m.slope || 45);                               // line slope at LAT
  const h = (lv) => Math.max(0.3, lv - T0 - bed);                  // fairlead above the seabed
  const hL = h(levels.LAT), hM = h(levels.MAX), X = hL / Math.tan(beta);
  const len = (x, hh) => Math.hypot(x, hh);
  const tide = len(X, hM) - len(X, hL);                            // stretch the elements take from LAT to the maximum level
  const share = Math.min(0.8, Math.max(0.1, +m.tideShare || E.tideShare));
  const Le = Math.max(1, Math.ceil(((tide / (share * E.strain)) * 10)) / 10); // the tide uses this share of the working elongation
  const toCase = (L) => ({ combo: L.combo, level: L.level, hh: h(L.level), H: Math.max(L.dirs.Y.total / n / Math.sin(alpha), L.dirs.X.total / n / Math.cos(alpha)) });
  const slsCases = sls.map(toCase);
  const cases = loads.map((L) => ({ combo: L.combo, level: L.level, hh: h(L.level), H: Math.max(L.dirs.Y.total / n / Math.sin(alpha), L.dirs.X.total / n / Math.cos(alpha)) }));
  // one line: tension from its stretch; s0 the stretch at LAT from the pretension
  const solve = (k, s0, c) => {
    const T = (x) => Math.max(0, k * (s0 + len(x, c.hh) - len(X, hL)));
    const Th = (x) => (T(x) * x) / len(x, c.hh);
    const net = (d) => Th(X + d) - Th(X - d);
    let lo = 0, hi = X * 0.95;
    if (net(hi) < c.H) return { d: Infinity, T: Infinity, Th: Infinity, V: Infinity };
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (net(mid) < c.H) lo = mid; else hi = mid; }
    const d = (lo + hi) / 2, Tw = T(X + d), l = len(X + d, c.hh);
    return { d, T: Tw, Th: (Tw * (X + d)) / l, V: (Tw * c.hh) / l, strain: Tw / k / Le, Tlee: T(X - d) };
  };
  // vertical pull of both lines at the maximum level, at rest, draws the pontoon down
  const walk = floats.walkway, b = waterplane(walk.sec.rects, walk.ini.T).b * walk.sec.cover;
  const reserve = walk.checks.find((c) => c.name.startsWith("Reserve buoyancy"))?.value ?? 0;
  const restOf = (k, s0) => { const Trest = k * (s0 + tide), Vrest = (2 * Trest * hM) / len(X, hM); return { Trest, Vrest, dT: (Vrest * n) / lay.walkLen / (gw * b) }; };
  let pick = null, best = null;
  outer: for (const F of E.sizes) for (let k1 = 1; k1 <= E.perLine; k1++) {
    const Fr = F * k1, k = Fr / (E.strain * Le), s0 = (E.pretension * Fr) / k;
    const rows = cases.map((c) => ({ ...c, ...solve(k, s0, c) }));
    const gov = rows.reduce((a, r) => (r.T > a.T ? r : a), rows[0]);
    const rest = restOf(k, s0);
    const srows = slsCases.map((c) => ({ ...c, ...solve(k, s0, c) }));
    const sgov = srows.length ? srows.reduce((a, r) => (r.d > a.d ? r : a), srows[0]) : gov;
    pick = { F, count: k1, Fr, k, s0, rows, gov, rest, sgov };
    const score = Math.max(gov.T / Fr, sgov.d / E.offset, C.FREEBOARD.reserve / Math.max(1e-6, reserve - rest.dT) * (reserve - rest.dT > 0 ? 1 : 1e6));
    pick.score = score;
    if (!best || score < best.score) best = { ...pick, score };
    if (score <= 1) break outer;
  }
  if (best.score > 1) pick = best;
  const { F, count, Fr, k, s0, rows, gov, sgov } = pick;
  checks.push(check("Moorings", "Elastic line tension (rated working load)", gov.T, Fr, {
    unit: "kN", src: E.src,
    working: [
      `${n} mooring points along ${fx(lay.walkLen, 1)} m; at each, two lines crossed at ${fx(deg(alpha), 0)}° to the arm in plan, sloping ${fx(deg(beta), 0)}° at LAT`,
      `Fairlead above the bed: ${fx(hL, 2)} m at LAT, ${fx(hM, 2)} m at the maximum level; anchor ${fx(X, 2)} m out in plan; line ${fx(len(X, hL), 2)} m long at LAT`,
      `The tide stretches the line ${fx(tide, 3)} m → elements ${fx(Le, 1)} m long (the tide uses ${fx(share * 100, 0)} % of the ${fx(E.strain * 100, 0)} % working elongation)`,
      `${count} × ${F} kN element${count > 1 ? "s" : ""} in parallel: rated ${fx(Fr, 0)} kN at ${fx(E.strain * 100, 0)} % → k = ${fx(k, 2)} kN/m; pretension ${fx(E.pretension * 100, 0)} % = ${fx(E.pretension * Fr, 1)} kN at LAT`,
      `Governing: ${gov.combo.name}; pull per point along the line H = max(Hy/sin α, Hx/cos α) = ${fx(gov.H, 2)} kN`,
      `Both lines of the pair: windward stretched, leeward relaxed (${fx(gov.Tlee, 2)} kN): offset ${fx(gov.d, 3)} m → T* = ${fx(gov.T, 2)} kN, elongation ${fx(gov.strain * 100, 0)} %`,
    ],
  }));
  checks.push(check("Moorings", "Sway in service (elastic lines)", sgov.d, E.offset, {
    unit: "m", src: `${C.SLS.src}; project criterion: gangway toe, berths and services allow ${E.offset} m`,
    working: [`${sgov.combo.name}: pull per point ${fx(sgov.H, 2)} kN → offset ${fx(sgov.d, 3)} m in the direction of the pull (at the strength loads ${fx(gov.d, 3)} m)`],
  }));
  // riser: chain or rope between the element and the anchor and pontoon, FOS 3 on MBL after corrosion
  const loss = C.CHAIN.corrosion * life;
  const chainD = C.CHAIN.sizes.find((d) => C.CHAIN.mbl(Math.max(1, d - loss)) / C.CHAIN.fos >= gov.T) || C.CHAIN.sizes.at(-1);
  checks.push(check("Moorings", "Riser chain to the anchor (MBL / FOS)", gov.T, C.CHAIN.mbl(Math.max(1, chainD - loss)) / C.CHAIN.fos, {
    unit: "kN", src: C.CHAIN.src, working: [`Studless R3 Ø${chainD} mm, ${fx(chainD - loss, 1)} mm after ${life} years: MBL ${fx(C.CHAIN.mbl(chainD - loss), 0)} kN / ${C.CHAIN.fos}`],
  }));
  const shackle = sizeShackle(gov.T, C.CHAIN.fos, loss, chainD);
  checks.push(check("Moorings", "Shackles (MBS / FOS)", C.CHAIN.fos * gov.T, shackle.mbsEnd, { unit: "kN", src: C.SHACKLE.src, working: [`Bow shackle WLL ${shackle.wll} t, MBS after corrosion ${fx(shackle.mbsEnd, 0)} kN`] }));
  const { Trest, Vrest, dT } = pick.rest;
  checks.push(check("Moorings", "Reserve buoyancy with the line pull", reserve - dT, C.FREEBOARD.reserve, {
    unit: "m", sense: "min", src: "AS 3962 Cl 4.7.1(b) with the elastic lines' vertical pull",
    working: [`At the maximum level each line pulls ${fx(Trest, 2)} kN; two lines per point → ${fx(Vrest, 2)} kN down, ${fx((Vrest * n) / lay.walkLen, 3)} kN/m`, `Extra draft ${fx(dT * 1000, 1)} mm → reserve ${fx(reserve, 4)} − ${fx(dT, 4)} = ${fx(reserve - dT, 4)} m`],
  }));
  // anchor: the line arrives at its slope, so the anchor resists uplift as well
  const ga = rows.reduce((a, r) => (r.T > a.T ? r : a), rows[0]);
  const kind = m.anchor === "drag" ? "block" : m.anchor || "block";
  const anchor = anchorDesign(p, kind, { T: ga.T, H: ga.Th, V: ga.V }, gw, { life });
  checks.push(...anchor.checks);
  // sway stiffness about the mean level (both lines), all points
  const cm = { hh: h((levels.LAT + levels.HAT) / 2), H: 0 };
  const Tm = (x) => Math.max(0, k * (s0 + len(x, cm.hh) - len(X, hL))), Thm = (x) => (Tm(x) * x) / len(x, cm.hh);
  const dd = 0.01, kx = (Thm(X + dd) - Thm(X - dd)) / (2 * dd) * 2;
  return { type: "elastic", score: pick.score, spacing, n, rows, gov, F, count, Fr, k, Le, X, tide, chainD, shackle, anchor, block: { side: anchor.side || 0.5, kind: anchor.kind }, checks, stiffness: kx * n, angle: alpha, slope: beta, radius: X, Vrest };
}

/** Hinged arms to a quay wall. */
export function armsDesign(p, lay, floats, loads, levels, berth) {
  const m = p.mooring, A = C.ARMS, checks = [], life = +p.site.life || 25;
  const n = Math.max(2, Math.ceil(lay.walkLen / Math.max(2, +m.spacing || 12)) + 1);
  const F = floats.walkway.freeboardDL;
  const zLo = levels.LAT + F, zHi = levels.MAX + F;
  const hinge = Number.isFinite(+m.armHinge) && m.armHinge !== null && m.armHinge !== "" ? +m.armHinge : (zLo + zHi) / 2;
  const dz = Math.max(Math.abs(hinge - zLo), Math.abs(zHi - hinge));
  const La = +m.armLength > 0 ? +m.armLength : Math.max(3, Math.ceil((dz / Math.sin(rad(A.maxAngle))) * 2) / 2);
  const th = Math.asin(Math.min(1, dz / La)), psi = rad(+m.armPlan || A.plan);
  checks.push(check("Moorings", "Arm slope at the extreme levels", deg(th), A.maxAngle, {
    unit: "°", src: A.src,
    working: [`Deck from ${fx(zLo, 2)} m CD (LAT) to ${fx(zHi, 2)} m CD (maximum level); quay hinge at ${fx(hinge, 2)} m CD`, `Arm ${fx(La, 1)} m: slope asin(${fx(dz, 2)} / ${fx(La, 1)}) = ${fx(deg(th), 1)}°`, `The pontoon moves ${fx(La * (1 - Math.cos(th)) * 1000, 0)} mm towards the quay at the extreme levels; the gangway runway allows for it`],
  }));
  // axial force per arm: two arms in a V at ±ψ to the quay normal
  const rows = loads.map((L) => {
    const Hy = L.dirs.Y.total / n, Hx = L.dirs.X.total / n;
    return { combo: L.combo, Hy, Hx, N: Math.max(Hy / (2 * Math.cos(psi)), Hx / (2 * Math.sin(psi))) / Math.cos(th) };
  });
  const kf = +p.fender.k || 400, engaged = Math.max(1, Math.min(n, Math.round(lay.moduleL / Math.max(2, +m.spacing || 12)) + 1));
  const Fb = 1.25 * Math.sqrt(2 * berth.E * kf);
  rows.push({ combo: { name: "1.25 × berthing impact (arms rigid, fender only)" }, Hy: Fb / engaged, Hx: 0, N: Fb / engaged / (2 * Math.cos(psi)) / Math.cos(th) });
  const gov = rows.reduce((a, r) => (r.N > a.N ? r : a), rows[0]);
  const lifeKey = [5, 25, 50, 75, 100].find((y) => life <= y) || 100;
  const loss = +p.piles.coating > 0 ? 0 : C.CORROSION.splash[lifeKey];
  let pick = null;
  for (const [d, t] of m.armD ? [[+m.armD, +m.armT || 9.5]] : A.sizes) {
    const s = steelCHS({ d: d - 2 * loss, t: Math.max(1, t - loss), grade: "C350", le: La * 1000 });
    const w = (steelCHS({ d, t, grade: "C350" }).props.A / 1e6) * 77; // kN/m
    const M = (1.2 * w * La * La) / 8;
    const u = Math.max(gov.N / s.phiNc + M / s.phiMs, gov.N / s.phiNs, M / Math.max(1e-9, s.phiMi(gov.N)));
    pick = { d, t, s, w, M, u };
    if (u <= 1) break;
  }
  const { d, t, s, M, u, w } = pick;
  checks.push(check("Moorings", "Mooring arms: axial force and self-weight bending", u, 1, {
    src: A.src,
    working: [
      `${n} points along ${fx(lay.walkLen, 1)} m, two arms each in a V at ${fx(deg(psi), 0)}° to the quay normal`,
      `Governing: ${gov.combo.name}: across ${fx(gov.Hy, 2)} kN, along ${fx(gov.Hx, 2)} kN per point → N* = max(Hy/2cos ψ, Hx/2sin ψ)/cos θ = ${fx(gov.N, 2)} kN, tension or compression`,
      `CHS ${d} × ${t} C350L0, ${fx(loss, 2)} mm corrosion off the outside: φNc = ${fx(s.phiNc, 1)} kN (le = ${fx(La, 1)} m, pinned), φNs = ${fx(s.phiNs, 1)} kN, φMs = ${fx(s.phiMs, 1)} kN·m`,
      `Self-weight 1.2 × ${fx(w, 3)} kN/m: M* = ${fx(M, 2)} kN·m; N*/φNc + M*/φMs = ${fx(gov.N / s.phiNc + M / s.phiMs, 3)}, M*/φMi(N*) = ${fx(M / Math.max(1e-9, s.phiMi(gov.N)), 3)}`,
    ],
  }));
  const pin = sizePin(gov.N, { b: 20, c: 12, g: 3 });
  checks.push(check("Moorings", "Arm hinge pins (both ends)", pin.u, 1, {
    src: C.PIN.src, working: [`Pin Ø${pin.d} A4-70 in double shear through a 20 mm lug between 12 mm clevis plates: F* = ${fx(gov.N, 2)} kN, φVf = ${fx(pin.phiV, 1)} kN, M = ${fx(pin.M, 3)} ≤ φM ${fx(pin.phiM, 3)} kN·m`],
  }));
  const rods = sizeRod(gov.N / 4 + (gov.N * 0.1) / 0.25 / 2, gov.N / 4, p.connections?.grade || "A4-70");
  checks.push(check("Moorings", "Quay bracket anchors", rods.u, 1, {
    src: C.BOLT.src, working: [`4 × M${rods.d} ${rods.name} on a 250 mm square into the quay wall; the pin 100 mm off the wall: N*tf = ${fx(gov.N / 4 + (gov.N * 0.1) / 0.25 / 2, 2)} kN, V*f = ${fx(gov.N / 4, 2)} kN per rod → ${fx(rods.u, 3)}`],
  }));
  const EA = (200000 * s.props.A) / 1e3; // kN
  const stiffness = 2 * n * (EA / La) * Math.cos(psi) ** 2 * Math.cos(th) ** 2;
  return { type: "arms", n, La, hinge, th, psi, d, t, loss, rows, gov, pin, rods, checks, stiffness, plan: La * Math.cos(th) * Math.cos(psi), block: { side: 0 } };
}
