// The parts of a marina beyond the floats and the piles' bending: what joins the pontoons,
// what holds them to the piles, the gangway, earthquake, serviceability and durability
// (AS 4997), and pontoons held by chains instead of piles.
//
// Every function returns checks in the same shape as analyse.js, each with its clause and
// the working with the numbers substituted.

import * as C from "./codes.js";
import { G, waterplane, initial } from "./hydro.js";
import { beamWinkler } from "./fe.js";
import { section } from "./model.js";
import { sectionDefaults } from "./project.js";

const fx = (v, d = 2) => (Number.isFinite(v) ? (+v.toFixed(d)).toString() : "–");
const mm = (m) => `${Math.round(m * 1000)} mm`;

export { check } from "./check.js";
import { check } from "./check.js";

// ------------------------------------------------------------------ steel helpers

/** SHS b × t (mm), cold-formed C350L0: section properties and AS 4100 capacities (kN, kN·m). */
export function shs(b, t, le = 0) {
  const fy = 350, bi = b - 2 * t;
  const A = b * b - bi * bi, I = (b ** 4 - bi ** 4) / 12, Z = I / (b / 2), S = (b ** 3 - bi ** 3) / 4;
  const r = Math.sqrt(I / A);
  // AS 4100 Table 5.2, cold-formed RHS flange supported on both edges: λsp = 30, λsy = 40
  const lsF = (bi / t) * Math.sqrt(fy / 250);
  const lep = 30, ley = 40;
  const Zc = Math.min(S, 1.5 * Z);
  const Ze = lsF <= lep ? Zc : lsF <= ley ? Z + ((ley - lsF) / (ley - lep)) * (Zc - Z) : Z * (ley / lsF);
  // Cl 6.2.4 form factor: effective width of each wall be = b(λey/λe) ≤ b (λey = 40 for CF RHS walls)
  const be = Math.min(bi, bi * (ley / Math.max(lsF, 1e-9)));
  const kf = (A - 4 * (bi - be) * t) / A;
  let ac = 1, ln = 0;
  if (le > 0) {
    const ab = -0.5; // AS 4100 Table 6.3.3(A): cold-formed hollow sections (stress-relieved) αb = −0.5
    ln = (le / r) * Math.sqrt(kf) * Math.sqrt(fy / 250);
    const aa = (2100 * (ln - 13.5)) / (ln * ln - 15.3 * ln + 2050);
    const lam = ln + aa * ab, eta = Math.max(0, 0.00326 * (lam - 13.5));
    const xi = ((lam / 90) ** 2 + 1 + eta) / (2 * (lam / 90) ** 2);
    ac = Math.min(1, xi * (1 - Math.sqrt(Math.max(0, 1 - (90 / (xi * lam)) ** 2))));
  }
  return {
    b, t, A, I, Z, Ze, r, fy, kf, alphaC: ac, lambdaN: ln, mass: (A / 1e6) * 7850,
    phiMs: (0.9 * fy * Ze) / 1e6, phiNt: (0.9 * fy * A) / 1e3, phiNc: (0.9 * ac * kf * fy * A) / 1e3,
    phiVv: (0.9 * 0.6 * fy * 2 * (b - 2 * t) * t) / 1e3, EI: (200000 * I) / 1e9,
  };
}

export { boltCapacity, sizeRod } from "./fittings.js";
import { boltCapacity, sizeRod, sizePin, plateOnPin, steelFillet, boxWeld, lugWeld, sizeShackle } from "./fittings.js";

// ------------------------------------------------------------------ connections

/** Finger root actions: berthing on the tip (1.25 × the fender force) or the moored boat beam-on. */
export function fingerRoot(p, lay, loads, berth) {
  const kf = +p.fender.k || 400;
  const Fb = 1.25 * Math.sqrt(2 * berth.E * kf);
  const boatX = Math.max(...loads.map((L) => L.combo.wind * (L.parts.windX / Math.max(1, L.parts.shelter * lay.sides)) + L.combo.current * (L.parts.boatCurX / Math.max(1, L.parts.shelter * lay.sides))));
  const Mb = Fb * lay.fingerL, Mw = boatX * lay.fingerL / 2;
  return { Fb, kf, boatX, Mb, Mw, Mf: Math.max(Mb, Mw) };
}

/**
 * Module-to-module joints of the main walkway and finger-to-walkway joints.
 * In plan the arm spans between guide piles under the across-arm load; the joints are taken
 * at the worst place, over a pile (M = wL²/8 of a span between piles, an upper bound for a
 * continuous arm), with the along-arm force shared by the two lines of rods.
 */
export function connections(p, lay, floats, loads, berth, nPiles) {
  const checks = [], cn = p.connections;
  const grade = cn.grade, perSide = Math.max(1, +cn.rodsPerSide || 2), edge = 0.15;
  const ulsY = Math.max(...loads.map((L) => L.dirs.Y.total)), ulsX = Math.max(...loads.map((L) => L.dirs.X.total));
  const span = lay.walkLen / Math.max(1, nPiles - 1);
  const wY = ulsY / lay.walkLen;                     // kN/m across the arm
  const Mj = (wY * span * span) / 8;                 // kN·m in plan at a joint
  const z = Math.max(0.3, lay.walkW - 2 * edge);     // lever arm between the two lines of rods
  const Nx = ulsX / 2;                               // along-arm force through a joint
  const Trod = Mj / z / perSide + Nx / (2 * perSide);
  const Vh = (wY * span) / 2 / (2 * perSide);        // horizontal shear per rod
  const Vv = (1.5 * C.DECK_LIVE.point) / (2 * perSide); // 4.5 kN at the joint, 1.5 × Q (AS/NZS 1170.0 Cl 4.2.2)
  const V = Math.hypot(Vh, Vv);
  const rod = cn.rodD ? { ...boltCapacity(+cn.rodD, grade) } : sizeRod(Trod, V, grade);
  const u = (V / rod.phiVf) ** 2 + (Trod / rod.phiNtf) ** 2;
  const modular = p.type === "modular";
  checks.push(check("Connections", "Walkway module joint: rod tension and shear", Math.sqrt(u), 1, {
    unit: "", src: C.BOLT.src,
    working: [
      `In plan: across-arm load w = ${fx(ulsY, 1)} kN / ${fx(lay.walkLen, 1)} m = ${fx(wY, 3)} kN/m; ${nPiles} piles, span ${fx(span, 2)} m`,
      `Joint moment M* = w L² / 8 = ${fx(Mj, 2)} kN·m (joint over a pile, simply supported span: an upper bound for the continuous arm)`,
      `Along the arm N* = ${fx(ulsX, 1)} / 2 = ${fx(Nx, 2)} kN; two lines of ${perSide} rods ${fx(z, 2)} m apart`,
      `Rod tension N*tf = M*/(z·n) + N*/(2n) = ${fx(Mj, 2)}/(${fx(z, 2)}×${perSide}) + ${fx(Nx, 2)}/${2 * perSide} = ${fx(Trod, 2)} kN`,
      `Rod shear: horizontal wL/2/(2n) = ${fx(Vh, 2)} kN, vertical 1.5 × 4.5 kN/(2n) = ${fx(Vv, 2)} kN → V*f = ${fx(V, 2)} kN`,
      `M${rod.d} ${rod.name}: As ${rod.As} mm², Ac ${rod.Ac} mm², φNtf = 0.8 As fuf = ${fx(rod.phiNtf, 1)} kN, φVf = 0.8 × 0.62 fuf Ac = ${fx(rod.phiVf, 1)} kN`,
      `(V*/φVf)² + (N*/φNtf)² = ${fx(u, 3)} ≤ 1.0 (AS 4100 Cl 9.3.2.3); reported as its square root`,
    ],
    note: modular ? "Modular cubes are joined by the supplier's connector pins; use these actions to choose the pin and the number of connector rows." : "",
  }));
  // finger joints: cantilever from the walkway, worst of berthing on the tip and the moored boat's
  // beam-on wind and current shared along the finger
  const { Fb, kf, boatX, Mb, Mw, Mf } = fingerRoot(p, lay, loads, berth);
  const zf = Math.max(0.3, lay.fingerW - 2 * 0.1);
  // rods per side at the finger root: as given, more (up to 6) when the largest rod is not enough
  let nF = perSide, Tf, Vf, rodF, uf;
  for (;;) {
    Tf = Mf / zf / nF; Vf = Math.max(Fb, boatX) / (2 * nF);
    rodF = cn.rodD ? { ...boltCapacity(+cn.rodD, grade) } : sizeRod(Tf, Vf, grade);
    uf = (Vf / rodF.phiVf) ** 2 + (Tf / rodF.phiNtf) ** 2;
    if (uf <= 1 || cn.rodD || nF >= 6) break;
    nF++;
  }
  checks.push(check("Connections", "Finger root joint: rod tension and shear", Math.sqrt(uf), 1, {
    unit: "", src: `${C.BOLT.src}; AS 3962 Cl 4.9`,
    working: [
      `Berthing on the finger tip: F = 1.25 √(2 E k) = 1.25 √(2 × ${fx(berth.E, 2)} × ${fx(kf, 0)}) = ${fx(Fb, 2)} kN → M = F L = ${fx(Mb, 2)} kN·m (finger and walkway taken as rigid: conservative)`,
      `Moored boat beam-on to the finger: wind + current ${fx(boatX, 2)} kN spread along it → M = ${fx(Mw, 2)} kN·m`,
      `Root moment ${fx(Mf, 2)} kN·m; two lines of ${nF} rods${nF > perSide ? ` (raised from ${perSide} so the rods fit)` : ""} ${fx(zf, 2)} m apart: N*tf = ${fx(Tf, 2)} kN, V*f = ${fx(Vf, 2)} kN`,
      `M${rodF.d} ${rodF.name}: φNtf ${fx(rodF.phiNtf, 1)} kN, φVf ${fx(rodF.phiVf, 1)} kN; interaction ${fx(uf, 3)}`,
    ],
    note: "Fingers are usually stiffened at the root with knee braces or a corner plate; these rods are the minimum connection.",
  }));
  return { checks, joint: { Mj, Nx, Trod, V, rod, perSide, z, span }, finger: { Fb, Mf, Tf, Vf, rod: rodF, z: zf, perSide: nF } };
}

/** Pile guide frame: two SHS arms cantilevered from the pontoon face around the pile, rollers on the pile. */
export function pileGuides(p, piles, floats) {
  const checks = [], D = piles.ps.D;
  const gap = +p.connections.guideGap || 0.05;   // clearance each side between roller and pile
  const a = D + 2 * gap + 0.15;                   // lever from the pontoon face to the far roller line
  const H = Math.max(...piles.results.map((r) => r.H));
  const M = (H / 2) * a;                          // each arm takes half, cantilever
  let pick = null;
  // the arm must also take its root weld: fillet leg no larger than the wall (AS 4100 Cl 9.7.3.10 with the wall's shear)
  const rootWeld = (sx) => {
    const bw = boxWeld(sx.b, sx.b, { M, V: H / 2 });
    const wallMm = (0.9 * 0.6 * 430 * sx.t) / 1e3; // parent wall in shear along the weld toe, per mm
    const fw = C.STEEL_WELD.legs.filter((l) => l <= sx.t).map(steelFillet).find((f) => Math.min(f.perMm, wallMm) >= bw.f);
    return fw ? { ...fw, perMm: Math.min(fw.perMm, wallMm), wallMm } : null;
  };
  for (const [b, t] of C.SHS) { const s = shs(b, t); if (s.phiMs >= M && s.phiVv >= H / 2 && rootWeld(s)) { pick = s; break; } }
  pick ||= shs(...C.SHS[C.SHS.length - 1]);
  checks.push(check("Connections", "Pile guide arm bending", M, pick.phiMs, {
    unit: "kN·m", src: "AS 4100 Cl 5.1, 5.2 (cold-formed SHS C350L0)",
    working: [
      `Largest guide force H* = ${fx(H, 2)} kN (every pile case, berthing included)`,
      `Two SHS arms around a ${mm(D)} pile with ${mm(gap)} roller clearance each side: lever a = D + 2·gap + 0.15 = ${fx(a, 3)} m`,
      `M* = (H*/2)·a = ${fx(M, 2)} kN·m per arm; SHS ${pick.b} × ${pick.t}: Ze ${fx(pick.Ze / 1e3, 1)} × 10³ mm³, φMs = ${fx(pick.phiMs, 2)} kN·m, φVv = ${fx(pick.phiVv, 1)} kN`,
    ],
  }));
  checks.push(check("Connections", "Pile guide arm shear", H / 2, pick.phiVv, { unit: "kN", src: "AS 4100 Cl 5.11 (two webs)" }));
  // the frame is bolted to the pontoon: four rods, lever 0.3 m
  const rod = sizeRod(M / 0.3 / 2, H / 4, p.connections.grade);
  checks.push(check("Connections", "Pile guide anchor rods", Math.sqrt((H / 4 / rod.phiVf) ** 2 + (M / 0.3 / 2 / rod.phiNtf) ** 2), 1, {
    unit: "", src: C.BOLT.src,
    working: [`Four rods per arm base, 0.3 m apart: tension M*/0.3/2 = ${fx(M / 0.6, 2)} kN, shear H*/4 = ${fx(H / 4, 2)} kN → M${rod.d} ${rod.name}`],
  }));
  // the arm's root weld to its base plate: all round the SHS, moment and shear
  const bw = boxWeld(pick.b, pick.b, { M, V: H / 2 });
  const weld = rootWeld(pick) || { ...steelFillet(Math.min(pick.t, 12)), wallMm: (0.9 * 0.6 * 430 * pick.t) / 1e3 };
  weld.perMm = Math.min(weld.perMm, weld.wallMm);
  checks.push(check("Connections", "Pile guide arm root weld", bw.f, weld.perMm, {
    unit: "kN/mm", src: `${C.STEEL_WELD.src}; AS 4100 Cl 9.7.3.10 parent metal`,
    working: [`Fillet weld all round SHS ${pick.b} × ${pick.t}: Zw = bh + h²/3 = ${fx(bw.Zw, 0)} mm², length ${fx(bw.Lw, 0)} mm`, `M*/Zw = ${fx(bw.fn, 4)} kN/mm, V*/2h = ${fx(bw.fv, 4)} kN/mm → ${fx(bw.f, 4)} kN/mm`, `${weld.leg} mm fillet (no larger than the ${pick.t} mm wall) φvw = ${fx(steelFillet(weld.leg).perMm, 4)} kN/mm; wall in shear 0.9 × 0.6 fu t = ${fx(weld.wallMm, 4)} kN/mm`],
  }));
  // base plate bending between the arm and its rods (rods ±150 mm from the arm centre)
  const Trod = M / 0.3 / 2, e = Math.max(20, 150 - pick.b / 2), beff = 2 * e;
  const tp = [12, 16, 20, 25, 32].find((t) => (0.9 * 350 * beff * t * t) / 4 / 1e6 >= (Trod * e) / 1e3) || 32;
  const phiMp = (0.9 * 350 * beff * tp * tp) / 4 / 1e6;
  checks.push(check("Connections", "Pile guide base plate", (Trod * e) / 1e3, phiMp, {
    unit: "kN·m", src: "AS 4100 Cl 5.1 (plate in bending, plastic, G350)",
    working: [`Rod tension ${fx(Trod, 2)} kN, ${fx(e, 0)} mm from the SHS face; yield line width 2e = ${fx(beff, 0)} mm`, `M* = ${fx((Trod * e) / 1e3, 3)} kN·m ≤ φMs = 0.9 fy b t²/4 = ${fx(phiMp, 3)} kN·m with a ${tp} mm plate`],
  }));
  // roller axle: the whole guide force on one roller, axle in double shear through two bracket plates
  const axle = sizePin(H, { b: 100, c: 12, g: 5 });
  const brk = plateOnPin(H / 2, { d: axle.d, t: 12, R: axle.d + 20, fu: 430 });
  checks.push(check("Connections", "Pile guide roller axle and brackets", Math.max(axle.u, brk.u), 1, {
    src: `${C.PIN.src}; AS 4100 Cl 9.2.2.4`,
    working: [`H* = ${fx(H, 2)} kN on one 100 mm roller; axle Ø${axle.d} A4-70: φVf ${fx(axle.phiV, 1)} kN, M = F(b + 2c + 4g)/8 = ${fx(axle.M, 3)} ≤ φM ${fx(axle.phiM, 3)} kN·m`, `Bracket plates 2 × 12 mm: bearing ${fx(brk.bearing, 1)}, tear-out ${fx(brk.tear, 1)}, net ${fx(brk.net, 1)} kN for H/2`],
  }));
  return { checks, H, a, M, shs: pick, gap, rod, weld: { ...bw, weld }, plate: { t: tp, e, Trod }, axle, roller: { force: H, note: "UHMWPE or polyurethane rollers rated for H* at the guide" } };
}

// ------------------------------------------------------------------ gangway (gangway.js)

export { gangwayDesign, prattTruss } from "./gangway.js";

// ------------------------------------------------------------------ earthquake (AS 1170.4)

export function seismicBasis(p) {
  const lives = [5, 25, 50, 100];
  const life = lives.find((l) => +p.site.life <= l) || 100;
  const P = C.RETURN_PERIOD_EQ[life][Math.min(4, Math.max(1, +p.site.importance || 2))];
  const kp = C.kpOf(P), Z = +p.seismic.Z || 0;
  const kpZ = Math.max(C.EQ.kpZmin, kp * Z);
  return { P, kp, Z, kpZ, site: p.seismic.site || "De", Sp: +p.seismic.Sp || C.EQ.Sp, mu: +p.seismic.mu || C.EQ.mu };
}
/** Design spectrum Cd(T) = Ch(T) kpZ Sp/μ (AS 1170.4 Cl 6.2, 7.2). */
export const designCoefficient = (b, T) => C.spectralShape(b.site, T) * b.kpZ * b.Sp / b.mu;

// ------------------------------------------------------------------ AS 4997: life, durability

export function as4997(p, lay, floats) {
  const checks = [], advice = [];
  const cat = C.DESIGN_LIFE[p.design.category || "small"] || C.DESIGN_LIFE.small;
  const info = (c) => { if (c.pass) c.ratio = null; return c; };
  checks.push(info(check("Design basis", "Design working life", +p.site.life, cat.life, {
    unit: "years", sense: "min", src: C.DESIGN_LIFE.src,
    working: [`Category: ${cat.name} → design working life ${cat.life} years; this design uses ${p.site.life} years`],
  })));
  if (p.type === "concrete" || p.type === "attenuator") {
    const cov = +p.section.meshCover || 30, fc = +p.section.fc || 40;
    checks.push(info(check("Design basis", "Shell concrete strength for tidal/splash exposure", fc, C.DURABILITY.concreteShell.minFc, {
      unit: "MPa", sense: "min", src: C.DURABILITY.concreteShell.src,
    })));
    if (cov < 65) advice.push({ src: "AS 4997 Section 6", text: `Concrete shell cover ${cov} mm is below the AS 3600 Table 4.10.3.2 value for exposure C2 (65 mm). Thin pontoon shells rely on dense high-strength concrete and galvanised or stainless mesh instead; state that durability basis on the drawings.` });
  }
  return { checks, advice, category: cat };
}

// ------------------------------------------------------------------ chain moorings

/** Catenary of a chain from a fairlead h above the seabed carrying horizontal tension H (kN), submerged weight w (kN/m). */
export function catenary(h, H, w) {
  const s = Math.sqrt(h * h + (2 * h * H) / w);       // suspended length to the touch-down point
  const x = H > 0 ? (H / w) * Math.asinh((s * w) / H) : 0; // its horizontal projection
  return { s, x, T: H + w * h, V: w * s };
}

/** Chains crossed under the walkway at each mooring point, anchored by concrete blocks. */
export function mooringDesign(p, lay, floats, loads, levels, gw) {
  const m = p.mooring, checks = [], life = +p.site.life || 25;
  const n = Math.max(2, Math.ceil(lay.walkLen / Math.max(2, +m.spacing || 12)) + 1);
  const T = floats.walkway.ini.T;
  const angle = ((+m.angle || 45) * Math.PI) / 180; // chains in plan, to the arm
  const loss = C.CHAIN.corrosion * life;
  const submerged = 1 - 1025 / 7850;
  const cases = loads.map((L) => {
    const Hy = L.dirs.Y.total / n, Hx = L.dirs.X.total / n;
    // one chain of the crossed pair takes the load: its horizontal tension resolves both components
    const H = Math.max(Hy / Math.sin(angle), Hx / Math.cos(angle));
    const h = L.level - T - (+p.site.seabed);
    return { combo: L.combo, level: L.level, h, H, Hx, Hy };
  });
  const sizes = m.chainD ? [+m.chainD] : C.CHAIN.sizes;
  let pick = null;
  for (const d of sizes) {
    const dEnd = d - loss, w = (C.CHAIN.mass(d) * G * submerged) / 1000;
    const mbl = C.CHAIN.mbl(Math.max(1, dEnd));
    const rows = cases.map((c) => ({ ...c, ...catenary(c.h, c.H, w) }));
    const gov = rows.reduce((a, r) => (r.T > a.T ? r : a), rows[0]);
    pick = { d, dEnd, w, mbl, rows, gov };
    if (mbl / gov.T >= C.CHAIN.fos) break;
  }
  const { d, dEnd, w, mbl, rows, gov } = pick;
  const grounded = Math.max(5, 0.3 * gov.s);
  const chainLen = Math.ceil((Math.max(...rows.map((r) => r.s)) + grounded) * 2) / 2;
  const radius = Math.max(...rows.map((r) => r.x)) + grounded;
  checks.push(check("Moorings", "Chain tension (MBL / FOS)", gov.T, mbl / C.CHAIN.fos, {
    unit: "kN", src: C.CHAIN.src,
    working: [
      `${n} mooring points along ${fx(lay.walkLen, 1)} m, each with two chains crossed at ${fx((angle * 180) / Math.PI, 0)}° to the arm`,
      `Governing: ${gov.combo.name}, level ${fx(gov.level, 2)} m CD; fairlead under the pontoon ${fx(gov.h, 2)} m above the seabed`,
      `Per point: across ${fx(gov.Hy, 2)} kN, along ${fx(gov.Hx, 2)} kN → chain horizontal tension H = max(Hy/sin α, Hx/cos α) = ${fx(gov.H, 2)} kN`,
      `Chain Ø${d} mm studless R3, ${fx(C.CHAIN.mass(d), 1)} kg/m, submerged w = ${fx(w, 3)} kN/m; corrosion ${fx(C.CHAIN.corrosion, 2)} mm/yr × ${life} yr → Ø${fx(dEnd, 1)} mm at end of life`,
      `Catenary to touch-down: s = √(h² + 2hH/w) = ${fx(gov.s, 2)} m, T = H + wh = ${fx(gov.T, 2)} kN`,
      `MBL(Ø${fx(dEnd, 1)}) = 0.0223 d²(44 − 0.08d) = ${fx(mbl, 0)} kN; MBL / ${C.CHAIN.fos} = ${fx(mbl / C.CHAIN.fos, 1)} kN`,
    ],
  }));
  checks.push(check("Moorings", "Chain lies on the seabed at the anchor", chainLen - gov.s, 0, {
    unit: "m", sense: "min", src: "Catenary: horizontal pull only at the anchor block",
    working: [`Chain length ${fx(chainLen, 1)} m (longest suspended length + ${fx(grounded, 1)} m on the bed); anchor ${fx(radius, 1)} m from the fairlead in plan`],
  }));
  // dead-weight anchor block: slides on the seabed
  const mu = C.ANCHOR.mu[p.piles.soil.type === "clay" ? "clay" : "sand"];
  const Wsub = (C.ANCHOR.fos * gov.H) / mu;
  const vol = Wsub / (C.ANCHOR.gammaC - gw);
  const side = Math.ceil(Math.cbrt(vol) * 10) / 10;
  checks.push(check("Moorings", "Anchor block sliding", gov.H, (mu * (side ** 3) * (C.ANCHOR.gammaC - gw)) / C.ANCHOR.fos, {
    unit: "kN", src: C.ANCHOR.src,
    working: [`Required submerged weight W' = FOS·H/μ = ${C.ANCHOR.fos} × ${fx(gov.H, 2)} / ${mu} = ${fx(Wsub, 1)} kN`, `Concrete block ${fx(side, 1)} m cube (${fx(side ** 3 * C.ANCHOR.gammaC / G, 1)} t in air)`],
  }));
  // ---- fittings: shackles at both ends, the padeye on the pontoon, the U-bar in the block
  const fit = mooringFittings(p, gov, d, loss, life, side);
  checks.push(...fit.checks);
  // the hanging chain is weight on the pontoon
  const walk = floats.walkway, sec = walk.sec;
  const b = waterplane(sec.rects, walk.ini.T).b * sec.cover;
  const hMax = levels.MAX - T - (+p.site.seabed);
  const Vstatic = 2 * w * hMax * n / lay.walkLen;     // kN/m along the walkway
  const dT = Vstatic / (gw * b);
  const reserve = walk.checks.find((c) => c.name.startsWith("Reserve buoyancy"));
  const resid = (reserve?.value ?? 0) - dT;
  checks.push(check("Moorings", "Reserve buoyancy with the hanging chains", resid, C.FREEBOARD.reserve, {
    unit: "m", sense: "min", src: "AS 3962 Cl 4.7.1(b) with the chain weight",
    working: [`Two chains per point hanging ${fx(hMax, 2)} m at the maximum level: ${fx(2 * w * hMax, 2)} kN per point → ${fx(Vstatic, 3)} kN/m`, `Extra draft ${fx(dT * 1000, 1)} mm; reserve ${fx(reserve?.value ?? 0, 4)} − ${fx(dT, 4)} = ${fx(resid, 4)} m`],
  }));
  // horizontal stiffness of the crossed pair at a quarter of the governing load (for the sway period)
  const H0 = Math.max(0.5, gov.H / 4);
  const xOf = (H) => chainLen - catenary(gov.h, H, w).s + catenary(gov.h, H, w).x;
  const dH = H0 * 0.05, kc = dH / (xOf(H0 + dH) - xOf(H0));
  const stiffness = 2 * kc * n; // both chains of each pair, all points
  return { type: "chains", n, d, dEnd, w, mbl, rows, gov, chainLen, radius, grounded, block: { side, Wsub, mu }, checks, stiffness, angle, Vstatic, fittings: fit };
}

/**
 * Mooring fittings for the governing chain tension T at the fairlead: a bow shackle at each end
 * (MBS ≥ FOS × T after corrosion, through an enlarged end link), a galvanised G350 padeye on a base
 * plate through-bolted to the pontoon (a cast-in nib in a concrete pontoon, the frame in a framed one),
 * and a galvanised D500N U-bar cast into the anchor block.
 */
export function mooringFittings(p, gov, chainD, loss, life, blockSide) {
  const checks = [], T = gov.T, Th = gov.H, Tv = gov.V;
  const shackle = sizeShackle(T, C.CHAIN.fos, loss, chainD);
  checks.push(check("Moorings", "Shackles (MBS / FOS)", C.CHAIN.fos * T, shackle.mbsEnd, {
    unit: "kN", src: C.SHACKLE.src,
    working: [`Chain tension at the fairlead T = ${fx(T, 2)} kN; FOS ${C.CHAIN.fos} as for the chain → MBS ≥ ${fx(C.CHAIN.fos * T, 1)} kN`,
      `Bow shackle WLL ${shackle.wll} t: MBS = 6 × WLL = ${fx(shackle.mbs, 0)} kN; body Ø${shackle.body} mm less ${fx(loss, 1)} mm corrosion over ${life} years → ${fx(shackle.mbsEnd, 0)} kN`,
      `Pin Ø${shackle.pin} mm through an enlarged end link of the Ø${chainD} chain (clear about ${fx(C.SHACKLE.endLink * chainD, 0)} mm)${shackle.fits ? "" : ": does not fit, use a larger end link or a joining shackle"}`],
  }));
  // padeye: plate thickness that fits the shackle jaw (6 mm clear) and carries T*
  const dpin = shackle.pin, R = dpin + 30;
  const tps = C.PADEYE.plates.filter((t) => t <= shackle.width - 6);
  let pe = null;
  for (const t of tps.length ? tps : [C.PADEYE.plates[0]]) { pe = plateOnPin(T, { d: dpin, t, R, fu: C.PADEYE.fu }); if (pe.u <= 1) break; }
  const ang = Math.atan2(Tv, Th);
  const lw = lugWeld(2 * R + 100, R + 15, { H: Th, V: Tv });
  const weld = C.STEEL_WELD.legs.map(steelFillet).find((f) => f.perMm >= lw.f) || steelFillet(C.STEEL_WELD.legs.at(-1));
  const s = 250; // rods on a 250 mm square under the padeye
  const Nr = Tv / 4 + (Th * ((R + 15 + 20) / 1000)) / (s / 1000) / 2, Vr = Th / 4;
  const rods = sizeRod(Nr, Vr, p.connections?.grade || "A4-70");
  checks.push(check("Moorings", "Pontoon padeye, weld and bolts", Math.max(pe.u, lw.f / weld.perMm, rods.u), 1, {
    src: C.PADEYE.src,
    working: [`T* = ${fx(T, 2)} kN at ${fx((ang * 180) / Math.PI, 0)}° below horizontal (H ${fx(Th, 2)} kN, V ${fx(Tv, 2)} kN)`,
      `Padeye ${pe.t} mm G350, hole Ø${pe.dh} for the Ø${dpin} pin, edge radius ${R} mm: bearing ${fx(pe.bearing, 1)}, tear-out ${fx(pe.tear, 1)}, net ${fx(pe.net, 1)} kN`,
      `Fillet welds 2 × ${fx(lw.L, 0)} mm, pin ${fx(lw.e, 0)} mm up: ${fx(lw.f, 4)} kN/mm ≤ ${weld.leg} mm fillet ${fx(weld.perMm, 4)} kN/mm`,
      `Base plate on 4 × M${rods.d} ${rods.name} at ${s} mm: N*tf = ${fx(Nr, 2)} kN, V*f = ${fx(Vr, 2)} kN per rod → interaction ${fx(rods.u, 3)}`],
  }));
  let nib = null;
  if (p.type === "concrete" || p.type === "attenuator") {
    // punching of the rod group's 150 mm backing plate through a cast-in nib (AS 3600 Cl 9.3.3, βh = 1)
    const fc = +p.section.fc || 40, cover = 30;
    for (const t of [150, 200, 250, 300, 350]) {
      const dom = t - cover, u = 4 * (s + 150 + dom);
      const fcv = Math.min(0.17 * (1 + 2 / 1) * Math.sqrt(fc), 0.34 * Math.sqrt(fc));
      const phiV = (0.7 * u * dom * fcv) / 1e3;
      nib = { t, dom, u, fcv, phiV };
      if (phiV >= T) break;
    }
    checks.push(check("Moorings", "Concrete nib at the padeye (punching)", T, nib.phiV, {
      unit: "kN", src: "AS 3600 Cl 9.3.3 (φ = 0.7, fcv ≤ 0.34√f'c)",
      working: [`Rods and a backing plate spread the pull over ${s + 150} mm square; nib ${nib.t} mm thick cast into the shell (dom ${nib.dom} mm)`, `u = 4(${s + 150} + dom) = ${fx(nib.u, 0)} mm; fcv = ${fx(nib.fcv, 2)} MPa → φVuc = ${fx(nib.phiV, 1)} kN ≥ T* ${fx(T, 1)} kN`],
    }));
  } else if (p.type === "modular") {
    checks.push(check("Moorings", "Mooring connector on the cubes (supplier)", T, null, { unit: "kN", src: "Supplier's rated mooring connector", working: [`The cube supplier's mooring connector must be rated for T* = ${fx(T, 2)} kN at ${fx((ang * 180) / Math.PI, 0)}° below horizontal`] }));
  }
  // U-bar cast into the anchor block: two legs, corrosion on the exposed loop, development in the block
  const fcB = 32, cov = 75;
  let ub = null;
  for (const db of [20, 24, 28, 32, 36, 40]) {
    const dEnd = db - loss, phiN = (0.8 * 500 * 2 * Math.PI * dEnd * dEnd) / 4 / 1e3;
    const k2 = (132 - db) / 100, Lsy = Math.max((0.5 * 500 * db) / (k2 * Math.sqrt(fcB)), 29 * db);
    ub = { db, dEnd, phiN, Lsy, fits: Lsy <= blockSide * 1000 - cov };
    if (phiN >= T && ub.fits) break;
  }
  checks.push(check("Moorings", "Anchor block U-bar", T, ub.fits ? ub.phiN : 0, {
    unit: "kN", src: "AS 3600 Cl 2.2.2 (φ = 0.8), Cl 13.1.2.2 (Lsy.tb, k1 = k3 = 1), f'c 32 MPa",
    working: [`N${ub.db} galvanised U-bar, two legs, Ø${fx(ub.dEnd, 1)} mm after ${fx(loss, 1)} mm loss: φNs = 0.8 × 500 × 2 × π d²/4 = ${fx(ub.phiN, 1)} kN`, `Development Lsy.tb = 0.5 fsy db / (k2 √f'c) ≥ 29 db = ${fx(ub.Lsy, 0)} mm; block ${fx(blockSide * 1000, 0)} mm less ${cov} mm cover${ub.fits ? "" : ": the block is too small for this bar, enlarge it"}`],
  }));
  return { checks, shackle, padeye: { ...pe, R, weld, lw, rods, s }, nib, ubar: ub, T, angle: ang };
}
