// The gangway, member by member: two side trusses (Pratt, verticals at every panel point) with the
// deck on the bottom chords, the top chords as the handrails, cross beams under the deck at each
// panel point, extruded deck planks, plan bracing in the deck plane, the hinge at the shore and the
// rollers on the landing pontoon.
//
// The truss is solved by the stiffness method (fe.js truss2d) for every load case, and every member
// is chosen as the lightest section in the list that passes. Aluminium members are checked with the
// welded (heat-affected zone) strengths wherever a weld is on them (aluminium.js, AS/NZS 1664.1
// Section 7). The top chord is a half-through truss chord held sideways only by the U-frames
// (post + cross beam): its buckling length comes from the U-frame stiffness.
//
// Loads: AS 3962 Cl 4.5 (4 kPa or 4.5 kN for unrestricted access), AS/NZS 1170.1 Table 3.3 on the
// handrails, AS/NZS 1170.0 Cl 4.2.2 combinations, wind from the arm's design wind speed.

import * as C from "./codes.js";
import { G, waterplane, initial } from "./hydro.js";
import { beamWinkler, truss2d } from "./fe.js";
import { section } from "./model.js";
import { sectionDefaults } from "./project.js";
import { aluRHS, aluFillet, plateStress, UNWELDED } from "./aluminium.js";
import { steelRHS } from "./members.js";
import { sizePin, steelFillet, boxWeld, lugWeld, plateOnPin, sizeRod, boltCapacity } from "./fittings.js";
import { check, fx, mm } from "./check.js";

const areaOf = ([h, b, t]) => h * b - (h - 2 * t) * (b - 2 * t);
const byArea = (list) => [...list].sort((x, y) => areaOf(x) - areaOf(y));

/** Pratt truss with n panels of a (m), depth h: bottom nodes 0..n, top nodes n+1..2n+1. */
export function prattTruss(n, a, h) {
  const nodes = [], mem = [];
  for (let i = 0; i <= n; i++) nodes.push([i * a, 0]);
  for (let i = 0; i <= n; i++) nodes.push([i * a, h]);
  const B = (i) => i, T = (i) => n + 1 + i;
  for (let i = 0; i < n; i++) mem.push({ i: B(i), j: B(i + 1), g: "bottom" });
  for (let i = 0; i < n; i++) mem.push({ i: T(i), j: T(i + 1), g: "top" });
  for (let i = 0; i <= n; i++) mem.push({ i: B(i), j: T(i), g: "post" });
  for (let i = 0; i < n; i++) {
    // end diagonals rise from the supports; inner diagonals slope down towards mid-span (tension under gravity)
    if (i === 0) mem.push({ i: B(0), j: T(1), g: "diagonal" });
    else if (i === n - 1) mem.push({ i: B(n), j: T(n - 1), g: "diagonal" });
    else if (i < n / 2) mem.push({ i: T(i), j: B(i + 1), g: "diagonal" });
    else mem.push({ i: T(i + 1), j: B(i), g: "diagonal" });
  }
  return { nodes, mem, B, T, n, a, h, supports: { [B(0)]: [1, 1], [B(n)]: [0, 1] } };
}

/** Nodal loads: panel loads p(i) (kN, down) at the bottom nodes, pt(i) at the top nodes, ends at half. */
function panelLoads(tr, pb, pt = () => 0) {
  const out = [];
  for (let i = 0; i <= tr.n; i++) {
    const f = i === 0 || i === tr.n ? 0.5 : 1;
    const b = pb(i) * f, t = pt(i) * f;
    if (b) out.push({ n: tr.B(i), Fy: -b });
    if (t) out.push({ n: tr.T(i), Fy: -t });
  }
  return out;
}

export function gangwayDesign(p, lay, floats, gangway, gw, env = {}) {
  const alu = p.gangway.material !== "steel";
  const prev = alu ? C.setAlloy(p.gangway.alloy || "6061-T6") : null;
  try { return gangwayCore(p, lay, floats, gangway, gw, env); } finally { if (prev) C.setAlloy(prev); }
}

function gangwayCore(p, lay, floats, gangway, gw, env = {}) {
  const g = p.gangway, L = gangway.length, w = lay.gangwayW + 0.1; // w: truss centres (clear width + chords)
  const alu = g.material !== "steel", welded = !(alu && g.joints === "bolted");
  const E = alu ? C.ALUMINIUM.E : 200000, rho = alu ? C.ALUMINIUM.density : 7850;
  const live0 = C.GANGWAY_LIVE[p.access === "restricted" ? "restricted" : "unrestricted"];
  const live = C.useOf(p) === "ferry" ? { ...live0, udl: Math.max(live0.udl, +p.design.crowd || C.USES.ferry.crowd) } : live0;
  const HR = C.HANDRAIL, Q = live.udl, P = live.point;
  const SQ = byArea(alu ? C.ALU_SHS : C.STEEL_SHS), RH = byArea(alu ? C.ALU_RHS : C.STEEL_RHS);
  const PO = byArea([...SQ, ...RH]); // posts: SHS, or RHS set deep across the gangway (U-frame bending)
  const cap = ([h, b, t], o) => (alu ? aluRHS(h, b, t, { ...o, welded: welded ? o.welded : "none" }) : steelRHS(h, b, t, o));
  const matName = alu ? C.ALUMINIUM.name.split(" ")[0] : "C350L0";
  const n = Math.max(2, 2 * Math.ceil(L / (2 * (+g.panel || 1.0)))), a = L / n;
  const wind = env.wind ? env.wind.q : 0;
  const plank = { d: +g.deckDepth || 40, ts: +g.deckSkin || 3, pitch: +g.deckPitch || 50, bp: 200 };
  plank.kPa = (C.ALUMINIUM.density * ((2 * plank.ts + (plank.ts * (plank.d - 2 * plank.ts)) / plank.pitch) / 1000) * G) / 1000;

  // fillet welds: the smallest leg that carries f (kN/mm), never larger than the thinnest wall joined
  const legs = alu ? [3, 4, 5, 6, 8, 10] : [3, 4, 5, ...C.STEEL_WELD.legs];
  const fillet = (leg) => (alu ? aluFillet(leg) : steelFillet(leg));
  const weldFor = (f, tMax = Infinity) => {
    const ok = legs.filter((l) => l <= Math.max(3, tMax));
    for (const l of ok) { const fw = fillet(l); if (f <= fw.perMm) return fw; }
    return fillet(ok.at(-1));
  };
  const weldU = (f, tMax) => f / weldFor(f, tMax).perMm;

  // ---------------------------------------------------------------- one trial: depth h, dead load Gk
  const trial = (h, Gk, pick = {}) => {
    const tr = prattTruss(n, a, h), ld = Math.hypot(a, h), sinT = h / ld;
    const qG = (Gk * w) / 2, qQ = (Q * w) / 2;                       // kN/m per truss
    const Pg = qG * a, Pq = qQ * a, Ph = HR.vertical * a;
    const mid = n / 2;
    const cases = [
      { name: "1.2G + 1.5Q + 1.5 handrail", loads: panelLoads(tr, () => 1.2 * Pg + 1.5 * Pq, () => 1.5 * Ph) },
      { name: "1.2G + 1.5Q on the landward half", loads: panelLoads(tr, (i) => 1.2 * Pg + 1.5 * Pq * (i < mid ? 1 : i === mid ? 0.5 : 0)) },
      { name: "1.2G + 1.5Q on the seaward half", loads: panelLoads(tr, (i) => 1.2 * Pg + 1.5 * Pq * (i > mid ? 1 : i === mid ? 0.5 : 0)) },
      { name: "1.35G", loads: panelLoads(tr, () => 1.35 * Pg) },
      ...Array.from({ length: n - 1 }, (_, k) => ({ name: `1.2G + 1.5 × ${P} kN at panel point ${k + 1}`, loads: [...panelLoads(tr, () => 1.2 * Pg), { n: tr.B(k + 1), Fy: -1.5 * P }] })),
    ];
    const windCase = { name: "1.2G + Wu + 0.4Q", loads: panelLoads(tr, () => 1.2 * Pg + 0.4 * Pq) };
    const sls = { name: "Q (serviceability)", loads: panelLoads(tr, () => Pq) };
    const slsGQ = { name: "G + Q", loads: panelLoads(tr, () => Pg + Pq) };
    // forces do not depend on the sections (statically determinate); unit EA gives them
    const unit = tr.mem.map((m) => ({ ...m, EA: 1 }));
    const res = truss2d(tr.nodes, unit, tr.supports, [...cases, windCase, slsGQ].map((c) => c.loads));
    const env2 = (grp, rs = res.slice(0, cases.length)) => {
      let t = 0, c = 0, tc = null, cc = null;
      tr.mem.forEach((m, k) => { if (m.g !== grp) return; rs.forEach((r, ci) => { const N = r.N[k]; if (N > t) { t = N; tc = ci; } if (-N > c) { c = -N; cc = ci; } }); });
      return { t, c, tc: tc === null ? null : cases[tc]?.name, cc: cc === null ? null : cases[cc]?.name };
    };
    const F = { top: env2("top"), bottom: env2("bottom"), post: env2("post"), diagonal: env2("diagonal") };
    const reac = Math.max(...res.slice(0, cases.length).map((r) => Math.max(r.R[2 * tr.B(0) + 1] || 0, r.R[2 * tr.B(n) + 1] || 0)));
    const reacSLS = Math.max(res.at(-1).R[2 * tr.B(0) + 1] || 0, res.at(-1).R[2 * tr.B(n) + 1] || 0);
    const rW = res.at(-2), bottomW = Math.max(...tr.mem.map((m, k) => (m.g === "bottom" ? rW.N[k] : -Infinity)));
    return { tr, ld, sinT, qG, qQ, Pg, Pq, cases, res, F, reac, reacSLS, bottomW, h, Gk, sls };
  };

  const checksOf = (T, sel) => {
    const { tr, ld, sinT, F, h, Gk } = T;
    const out = [], am = a * 1000, hm = h * 1000, bm = w * 1000;
    // wind on the gangway: windward truss solidity (members and infill), leeward truss 80 % shielded
    const solid = Math.min(1, (2 * sel.chord[1] + (sel.post[1] * hm + sel.diag[1] * ld * 1000) / am) / hm + 0.2);
    const Aw = solid * h + (sel.beam[0] + plank.d) / 1000;
    const wLat = wind * C.CD_WIND.rectangular * Aw * 1.8;           // kN/m, Cd 2.0 rectangular members
    const Mlat = (wLat * L * L) / 8, Nlat = Mlat / w;
    // ---- diagonals
    const dg = cap(sel.diag, { lex: ld * 1000, ley: ld * 1000, welded: "ends" });
    const wDiag = welded ? F.diagonal.t > F.diagonal.c ? F.diagonal.t : F.diagonal.c : 0;
    const uDiag = Math.max(F.diagonal.t / dg.phiNt, F.diagonal.c / dg.phiNc, welded ? weldU(wDiag / (2 * sel.diag[1] + (2 * sel.diag[1]) / sinT), sel.diag[2]) : 0);
    // ---- cross beams (floor beams) at each panel point, span w between the trusses
    const Mdeck = Math.max(((1.2 * Gk + 1.5 * Q) * a * w * w) / 8, (1.2 * Gk * a * w * w) / 8 + (1.5 * P * w) / 4);
    const Vdeck = Math.max(((1.2 * Gk + 1.5 * Q) * a * w) / 2, (1.2 * Gk * a * w) / 2 + 1.5 * P);
    const Fu = C.RESTRAINT.factor * F.top.c;                       // restraint force at each U-frame top
    const Hrail = 1.5 * HR.horizontal * a;                          // handrail load per post
    const Mend = (Fu + Hrail) * h;                                  // U-frame moment, uniform along the beam
    const bmU = cap(sel.beam, {}), bmW = cap(sel.beam, { welded: "ends" });
    const uBeam = Math.max((Mdeck + Mend) / bmU.phiMx, Mend / bmW.phiMx, Vdeck / bmW.phiVx, welded ? weldU(boxWeld(sel.beam[0], sel.beam[1], { M: Mend, V: Vdeck }).f, Math.min(sel.beam[2], sel.post[2])) : 0);
    // ---- posts: cantilevers from the cross beam, welded at the base
    const ps = cap(sel.post, { lex: 2 * hm, ley: hm, welded: "ends" }); // x: across the gangway (U-frame cantilever), y: in the truss plane
    const uPost = Math.max(F.post.c / ps.phiNc + Mend / ps.phiMx, welded ? weldU(boxWeld(sel.post[0], sel.post[1], { N: F.post.c, M: Mend, V: Fu + Hrail }).f, Math.min(sel.post[2], sel.beam[2])) : 0);
    // ---- top chord: U-frame restraint (BS 5400-3 Cl 9.6.4 / EN 1993-2 Cl 6.3.4.2)
    const Ip = alu ? aluRHS(...sel.post).Ix : steelRHS(...sel.post).Ix, Ib = alu ? aluRHS(...sel.beam).Ix : steelRHS(...sel.beam).Ix;
    const delta = hm ** 3 / (3 * E * Ip) + (hm * hm * bm) / (2 * E * Ib); // mm per N at the chord
    const kSpring = 1 / (delta * am);                               // N/mm per mm
    const tc0 = alu ? aluRHS(...sel.chord) : steelRHS(...sel.chord);
    const EIc = E * tc0.Iy, Ncr = 2 * Math.sqrt(EIc * kSpring);
    const leU = Math.min(L * 1000, Math.max(am, Math.PI * Math.sqrt(EIc / Ncr)));
    const tcap = cap(sel.chord, { lex: am, ley: leU, welded: leU <= 1.05 * am ? "ends" : "within" });
    const Mh = (1.5 * HR.horizontal * a * a) / 10;                  // handrail load between posts, continuous
    const NeA = (Math.PI ** 2 * EIc) / am ** 2 / 1e3;
    const uTop = F.top.c / tcap.phiNc + Mh / (tcap.phiMy * Math.max(0.05, 1 - F.top.c / NeA));
    // ---- bottom chord: tension across the welded panel points; wind through the plan bracing
    const bc = cap(sel.chord, { lex: am, ley: am, welded: "ends" });
    const Nbt = Math.max(F.bottom.t, T.bottomW + Nlat), Nbc = Math.max(F.bottom.c, Nlat - T.bottomW);
    const uBot = Math.max(Nbt / bc.phiNt, Nbc / bc.phiNc);
    // ---- plan bracing diagonals in the end panels carry the wind shear
    const lpb = Math.hypot(a, w), Vlat = (wLat * L) / 2, Npb = (Vlat * lpb) / w; // one diagonal per end panel: N sin α = V, sin α = w/l
    const pb = cap(sel.brace, { lex: lpb * 1000, ley: lpb * 1000, welded: "ends" });
    const uBrace = Math.max(Npb / pb.phiNt, Npb / pb.phiNc);
    return { solid, Aw, wLat, Mlat, Nlat, dg, uDiag, Mdeck, Vdeck, Fu, Hrail, Mend, bmU, bmW, uBeam, ps, uPost, Ip, Ib, delta, kSpring, EIc, Ncr, leU, tcap, Mh, NeA, uTop, bc, Nbt, Nbc, uBot, lpb, Vlat, Npb, pb, uBrace };
  };

  const deflect = (T, sel) => {
    const A = (s) => areaOf(s);
    const EA = (grp) => (E * A(grp === "top" || grp === "bottom" ? sel.chord : grp === "post" ? sel.post : sel.diag)) / 1000; // kN
    const mem = T.tr.mem.map((m) => ({ ...m, EA: EA(m.g) }));
    const [r] = truss2d(T.tr.nodes, mem, T.tr.supports, [T.sls.loads]);
    const dLive = Math.abs(r.u[2 * T.tr.B(n / 2) + 1]);
    const EIeff = (2 * 5 * T.qQ * L ** 4) / (384 * dLive);      // both trusses, kN·m²
    return { dLive, EIeff };
  };

  const selfWeight = (sel, h) => {
    const ld = Math.hypot(a, h), m = (s) => (areaOf(s) / 1e6) * rho; // kg/m of member
    const truss = 2 * (2 * L * m(sel.chord) + (n + 1) * h * m(sel.post) + n * ld * m(sel.diag));
    const beams = (n + 1) * w * m(sel.beam) + 2 * Math.hypot(a, w) * m(sel.brace) * 2;
    const kgPerM = (truss + beams) / L + (plank.kPa * 1000 / G) * w;
    return { kgPerM, kPa: (kgPerM * G) / 1000 / w + 0.10 };
  };

  // ---------------------------------------------------------------- beam gangway (short spans)
  // Two side stringers (RHS) as simply supported beams carry the cross beams and the deck; handrail
  // posts cantilever from the cross-beam ends. Closed stringers: no lateral-torsional buckling.
  const beamDesign = () => {
    const STR = byArea([...RH, ...(alu ? [] : [])]).filter(([hh]) => hh >= 100);
    const RAIL = 1.0; // handrail height above the deck (m)
    let Gb = +g.dead || C.GANGWAY_SLS.deadKPa, pick = null;
    for (let iter = 0; iter < 4; iter++) {
      const qG = (Gb * w) / 2, qQ = (Q * w) / 2;
      const Aw = 0.2 * RAIL + 0.3 + plank.d / 1000;                            // stringer, infill and deck edge
      const wLat = wind * C.CD_WIND.rectangular * Aw * 1.8;
      const M1 = ((1.2 * qG + 1.5 * qQ) * L * L) / 8, M2 = (1.2 * qG * L * L) / 8 + (1.5 * P * L) / 4;
      const Mx = Math.max(M1, M2), V = Math.max(((1.2 * qG + 1.5 * qQ) * L) / 2, (1.2 * qG * L) / 2 + 1.5 * P);
      const MxW = ((1.2 * qG + 0.4 * qQ) * L * L) / 8, MyW = (wLat * L * L) / 8 / 2;
      const Mpost = 1.5 * HR.horizontal * a * RAIL;
      const post = lightest(SQ, (s0) => cap(s0, { welded: "ends" }).phiMx >= Mpost && weldU(boxWeld(s0[0], s0[1], { M: Mpost, V: 1.5 * HR.horizontal * a }).f, s0[2]) <= 1);
      const Mdeck = Math.max(((1.2 * Gb + 1.5 * Q) * a * w * w) / 8, (1.2 * Gb * a * w * w) / 8 + (1.5 * P * w) / 4);
      const Vdeck = Math.max(((1.2 * Gb + 1.5 * Q) * a * w) / 2, (1.2 * Gb * a * w) / 2 + 1.5 * P);
      const beamOK = (s0) => { const u0 = cap(s0, {}), uw = cap(s0, { welded: "ends" }); return Math.max((Mdeck + Mpost) / u0.phiMx, Mpost / uw.phiMx, Vdeck / uw.phiVx) <= 1; };
      const cb = lightest(RH, beamOK);
      let res = null;
      for (const st of STR) {
        const c0 = cap(st, { welded: welded ? "within" : "none" });
        const u = Math.max(Mx / c0.phiMx, V / c0.phiVx, MxW / c0.phiMx + MyW / c0.phiMy);
        const dLive = (5 * qQ * L ** 4) / (384 * c0.EIx);
        const mkg = (areaOf(st) / 1e6) * rho;
        const kgPerM = 2 * mkg + ((n + 1) * (w * (areaOf(cb) / 1e6) * rho + 2 * RAIL * (areaOf(post) / 1e6) * rho)) / L + 2 * (areaOf([50, 50, 3]) / 1e6) * rho + (plank.kPa * 1000 / G) * w;
        const kPa = (kgPerM * G) / 1000 / w + 0.10;
        const f1 = (Math.PI / (2 * L * L)) * Math.sqrt((2 * c0.EIx) / ((Gb * w) / G));
        res = { st, c0, u, dLive, f1, kgPerM, kPa, Mx, V, MxW, MyW, wLat, Aw, post, cb, Mpost, Mdeck, Vdeck, qG, qQ, Gb };
        if (u <= 1 && dLive <= L / C.GANGWAY_SLS.deflection && f1 >= C.GANGWAY_SLS.frequency) break;
      }
      pick = res;
      if (res.kPa <= Gb + 1e-9) break;
      Gb = Math.ceil(res.kPa * 20) / 20;
    }
    pick.ok = pick.u <= 1 && pick.dLive <= L / C.GANGWAY_SLS.deflection && pick.f1 >= C.GANGWAY_SLS.frequency && pick.kPa <= pick.Gb + 1e-9;
    pick.reac = pick.V; pick.reacSLS = ((pick.qG + pick.qQ) * L) / 2; pick.RAIL = RAIL;
    return pick;
  };

  // ---------------------------------------------------------------- search
  const lightest = (list, ok) => list.find(ok) || list[list.length - 1];
  const gType = g.type === "truss" || g.type === "beam" ? g.type : "auto";
  const beamR = gType === "beam" || (gType === "auto" && L <= C.GANGWAY_BEAM.autoSpan) ? beamDesign() : null;
  const useBeam = !!beamR && (gType === "beam" || beamR.ok);
  const chords = SQ.filter(([h]) => h <= 150 && h >= 50);
  const given = +g.chord > 0 ? [[+g.chord, +g.chord, +g.chordT || (alu ? 6 : 5)]] : chords;
  const depths = +g.depth > 0 ? [+g.depth] : [1.1, 1.2, 1.3, 1.4, 1.5];
  let Gk = +g.dead || C.GANGWAY_SLS.deadKPa, best = null;
  if (useBeam) Gk = beamR.Gb;
  for (let iter = 0; iter < 4 && !useBeam; iter++) {
    best = null;
    outer: for (const h of depths) {
      const T = trial(h, Gk);
      const base = { chord: given[0], post: SQ[0], diag: SQ[0], beam: RH[0], brace: SQ[0] };
      const diag = lightest(SQ, (s) => checksOf(T, { ...base, diag: s }).uDiag <= 1);
      const beam = lightest(RH, (s) => checksOf(T, { ...base, post: SQ.at(-1), diag, beam: s }).uBeam <= 1);
      for (const chord of given) {
        const post0 = PO.findIndex((s) => checksOf(T, { chord, diag, beam, brace: SQ[0], post: s }).uPost <= 1);
        for (let k = Math.max(0, post0); k < Math.min(PO.length, Math.max(0, post0) + 5); k++) {
          const s0 = { chord, post: PO[k], diag, beam, brace: SQ[0] };
          const brace = lightest(SQ, (s) => checksOf(T, { ...s0, brace: s }).uBrace <= 1);
          const sel = { ...s0, brace };
          const c = checksOf(T, sel);
          if (c.uTop > 1 || c.uBot > 1 || c.uPost > 1 || c.uBeam > 1 || c.uBrace > 1) continue;
          const d = deflect(T, sel);
          const m = (selfWeight(sel, h).kgPerM) / 1000; // t/m
          const f1 = (Math.PI / (2 * L * L)) * Math.sqrt(d.EIeff / (Gk * w / G));
          best = { T, sel, c, d, f1, m };
          if (d.dLive <= L / C.GANGWAY_SLS.deflection && f1 >= C.GANGWAY_SLS.frequency) break outer;
        }
      }
      if (!best && h === depths.at(-1)) {
        const sel = { chord: given.at(-1), post: PO.at(-1), diag, beam, brace: SQ.at(-1) };
        const c = checksOf(T, sel), d = deflect(T, sel);
        best = { T, sel, c, d, f1: (Math.PI / (2 * L * L)) * Math.sqrt(d.EIeff / (Gk * w / G)) };
      }
    }
    const sw = selfWeight(best.sel, best.T.h);
    best.sw = sw;
    if (sw.kPa <= Gk + 1e-9) break;
    Gk = Math.ceil(sw.kPa * 20) / 20;
  }
  let T, sel, K, D, f1, sw;
  if (useBeam) {
    T = { reac: beamR.reac, reacSLS: beamR.reacSLS, h: beamR.RAIL, qG: beamR.qG, qQ: beamR.qQ, F: null, ld: 0 };
    sel = { stringer: beamR.st, post: beamR.post, beam: beamR.cb, chord: beamR.st };
    K = { wLat: beamR.wLat };
    D = { dLive: beamR.dLive, EIeff: 2 * beamR.c0.EIx }; f1 = beamR.f1; sw = { kgPerM: beamR.kgPerM, kPa: beamR.kPa };
  } else ({ T, sel, c: K, d: D, f1, sw } = best);
  const h = T.h, checks = [];
  const desc = useBeam ? `RHS ${sel.stringer.join(" × ")} ${matName} stringers (beam gangway)` : `SHS ${sel.chord[0]} × ${sel.chord[2]} ${matName} chords`;
  const weldNote = alu ? (welded ? "Welded: strengths in the heat-affected zone (${matName} Ftyw ${C.ALUMINIUM.ftyw} MPa) wherever a weld is on the member" : "Bolted: unwelded strengths, net section at the bolt holes") : "Steel C350L0, AS 4100";
  const head = [
    `Span ${fx(L, 2)} m, truss centres ${fx(w, 2)} m, depth ${fx(h, 2)} m, ${n} panels of ${fx(a, 3)} m (Pratt truss, verticals at every panel point)`,
    `G = ${fx(Gk, 2)} kPa (self-weight ${fx(sw.kPa, 2)} kPa incl. 0.10 kPa fittings) → ${fx(T.qG, 3)} kN/m per truss; Q = ${Q} kPa → ${fx(T.qQ, 3)} kN/m per truss, or ${P} kN (AS 3962 Cl 4.5); handrail ${HR.vertical} kN/m down and ${HR.horizontal} kN/m sideways (${HR.src})`,
    `${weldNote}`,
  ];
  const Nchord = useBeam ? 0 : Math.max(T.F.top.c, T.F.bottom.t);
  if (useBeam) {
    const B0 = beamR, c0 = B0.c0, sm = alu ? "AS/NZS 1664.1 Cl 3.4.2, 3.4.16, 3.4.18, 3.4.20, 7.2" : "AS 4100 Cl 5.1, 5.2, 5.11, 8.3";
    const bhead = [`Beam gangway: span ${fx(L, 2)} m, stringers ${fx(w, 2)} m apart, cross beams at ${fx(a, 3)} m (${n} bays)`,
      `G = ${fx(Gk, 2)} kPa (self-weight ${fx(sw.kPa, 2)} kPa incl. 0.10 kPa fittings) → ${fx(B0.qG, 3)} kN/m per stringer; Q = ${Q} kPa → ${fx(B0.qQ, 3)} kN/m, or ${P} kN on one stringer (AS 3962 Cl 4.5)`, weldNote];
    checks.push(check("Gangway", "Stringers: bending, shear and wind", B0.u, 1, {
      src: sm,
      working: [...bhead,
        `M* = max[(1.2G + 1.5Q)L²/8, 1.2G L²/8 + 1.5P L/4] = ${fx(B0.Mx, 2)} kN·m; V* = ${fx(B0.V, 2)} kN`,
        `Wind (1.2G + Wu + 0.4Q): w = ${fx(B0.wLat, 3)} kN/m on both stringers → My* = ${fx(B0.MyW, 2)} kN·m each with Mx* = ${fx(B0.MxW, 2)} kN·m`,
        `${c0.desc}${alu && welded ? " (cross beams welded along it: HAZ strengths)" : ""}: φMx ${fx(c0.phiMx, 2)}, φMy ${fx(c0.phiMy, 2)} kN·m, φV ${fx(c0.phiVx, 1)} kN → ${fx(B0.u, 3)}`],
    }));
    checks.push(check("Gangway", "Handrail posts (cantilevers)", B0.Mpost, cap(B0.post, { welded: "ends" }).phiMx, {
      unit: "kN·m", src: `${sm}; ${HR.src}`, working: [`1.5 × ${HR.horizontal} kN/m × ${fx(a, 3)} m at ${B0.RAIL} m: M* = ${fx(B0.Mpost, 3)} kN·m; ${cap(B0.post, {}).desc}`],
    }));
    checks.push(check("Gangway", "Cross beams under the deck", Math.max((B0.Mdeck + B0.Mpost) / cap(B0.cb, {}).phiMx, B0.Vdeck / cap(B0.cb, { welded: "ends" }).phiVx), 1, {
      src: sm, working: [`Span ${fx(w, 2)} m at ${fx(a, 3)} m: M* = ${fx(B0.Mdeck, 3)} kN·m + post moment ${fx(B0.Mpost, 3)} kN·m; V* ${fx(B0.Vdeck, 2)} kN; ${cap(B0.cb, {}).desc}`],
    }));
    checks.push(check("Gangway", "Live load deflection", D.dLive, L / C.GANGWAY_SLS.deflection, { unit: "m", src: C.GANGWAY_SLS.src, working: [`δ = 5 qQ L⁴ / 384 EI = ${fx(D.dLive * 1000, 1)} mm ≤ L/${C.GANGWAY_SLS.deflection}`] }));
    checks.push(check("Gangway", "First vertical frequency", f1, C.GANGWAY_SLS.frequency, { unit: "Hz", sense: "min", src: C.GANGWAY_SLS.src, working: [`f1 = (π/2L²)√(2EI/m) = ${fx(f1, 2)} Hz`] }));
    checks.push(check("Gangway", "Dead load allowed covers the self-weight", sw.kPa, Gk, { unit: "kPa", src: "AS/NZS 1170.0; members as designed", working: [`${fx(sw.kgPerM, 1)} kg/m → ${fx(sw.kPa, 3)} kPa; design uses ${fx(Gk, 2)} kPa`] }));
  }
  if (!useBeam) {
  checks.push(check("Gangway", "Top chord: compression with handrail load (U-frame)", K.uTop, 1, {
    src: `${alu ? "AS/NZS 1664.1 Cl 3.4.7, 3.4.9, 4.1.1, 7.2.2" : "AS 4100 Cl 6.3.3, 8.4"}; ${C.RESTRAINT.src}`,
    working: [...head,
      `N* = ${fx(T.F.top.c, 2)} kN (${T.F.top.cc}), stiffness method on the truss`,
      `U-frame: post ${sel.post.join(" × ")} (I ${fx(K.Ip / 1e6, 3)} × 10⁶ mm⁴), cross beam ${sel.beam.join(" × ")} (I ${fx(K.Ib / 1e6, 3)} × 10⁶ mm⁴): δ = h³/3EIp + h²b/2EIb = ${fx(K.delta * 1e3, 4)} mm/kN`,
      `Spring k = 1/(δ·a) = ${fx(K.kSpring * 1e3, 4)} kN/m per m; Ncr = 2√(EI·k) = ${fx(K.Ncr / 1e3, 1)} kN → buckling length le = π√(EI/Ncr) = ${fx(K.leU / 1000, 2)} m (≥ the panel ${fx(a, 2)} m)`,
      `${K.tcap.desc}: φNc = ${fx(K.tcap.phiNc, 1)} kN (${K.leU <= 1.05 * a * 1000 ? "welds at the ends of the buckling length: unwelded column stress capped at φFcyw" : "welds within the buckling length: welded buckling constants"})`,
      `Handrail ${HR.horizontal} kN/m × 1.5 between posts: M* = 1.5 w a²/10 = ${fx(K.Mh, 3)} kN·m; φM = ${fx(K.tcap.phiMy, 2)} kN·m; amplified by 1/(1 − N*/Ne) with Ne(a) = ${fx(K.NeA, 0)} kN`,
      `N*/φNc + M*/[φM(1 − N*/Ne)] = ${fx(K.uTop, 3)} ≤ 1`],
  }));
  checks.push(check("Gangway", "Bottom chord: tension across the welded panel points", K.uBot, 1, {
    src: alu ? "AS/NZS 1664.1 Cl 3.4.1, 7.2.1" : "AS 4100 Cl 7.2, 6.3.3",
    working: [`Gravity: N* = ${fx(T.F.bottom.t, 2)} kN (${T.F.bottom.tc})`,
      `Wind on the gangway: solidity ${fx(K.solid, 2)}, area ${fx(K.Aw, 3)} m²/m, Cd ${C.CD_WIND.rectangular}, leeward truss 80 % → w = ${fx(K.wLat, 3)} kN/m; M = wL²/8 = ${fx(K.Mlat, 2)} kN·m across the deck → ± ${fx(K.Nlat, 2)} kN in the chords`,
      `With 1.2G + Wu + 0.4Q (AS/NZS 1170.0 Cl 4.2.2(d)): tension ${fx(K.Nbt, 2)} kN, compression ${fx(K.Nbc, 2)} kN`,
      `${K.bc.desc}: φNt = ${fx(K.bc.phiNt, 1)} kN, φNc (panel) = ${fx(K.bc.phiNc, 1)} kN → ratio ${fx(K.uBot, 3)}`],
  }));
  checks.push(check("Gangway", "Diagonals", K.uDiag, 1, {
    src: alu ? "AS/NZS 1664.1 Cl 3.4.1, 3.4.7, 7.2" : "AS 4100 Cl 6.3.3, 7.2",
    working: [`Tension ${fx(T.F.diagonal.t, 2)} kN (${T.F.diagonal.tc}); compression ${fx(T.F.diagonal.c, 2)} kN (${T.F.diagonal.cc || "none"})`,
      `Length ${fx(T.ld, 3)} m, pinned (welded ends); ${K.dg.desc}: φNt ${fx(K.dg.phiNt, 1)} kN, φNc ${fx(K.dg.phiNc, 1)} kN`],
  }));
  checks.push(check("Gangway", "Posts (verticals): compression and U-frame bending", K.uPost, 1, {
    src: `${alu ? "AS/NZS 1664.1 Cl 4.1.1, 7.2" : "AS 4100 Cl 8.3"}; ${C.HANDRAIL.src}`,
    working: [`N* = ${fx(T.F.post.c, 2)} kN (${T.F.post.cc}); restraint force 0.025 × ${fx(T.F.top.c, 1)} = ${fx(K.Fu, 3)} kN + handrail 1.5 × ${HR.horizontal} × a = ${fx(K.Hrail, 3)} kN at ${fx(h, 2)} m`,
      `Base moment M* = ${fx(K.Mend, 3)} kN·m; ${K.ps.desc} welded at the base: φNc ${fx(K.ps.phiNc, 1)} kN, φM ${fx(K.ps.phiMx, 3)} kN·m → ${fx(K.uPost, 3)}`],
  }));
  checks.push(check("Gangway", "Cross beams under the deck", K.uBeam, 1, {
    src: alu ? "AS/NZS 1664.1 Cl 3.4.2, 3.4.16, 3.4.18, 3.4.20, 7.2" : "AS 4100 Cl 5.1, 5.11",
    working: [`Span ${fx(w, 2)} m at ${fx(a, 3)} m centres: M* = max[(1.2G + 1.5Q)a w²/8, 1.2G a w²/8 + 1.5P w/4] = ${fx(K.Mdeck, 3)} kN·m; V* = ${fx(K.Vdeck, 2)} kN`,
      `U-frame moment ${fx(K.Mend, 3)} kN·m along the beam (welded to the posts)`,
      `${K.bmU.desc}: mid-span (unwelded) φM ${fx(K.bmU.phiMx, 2)} kN·m; ends (welded) φM ${fx(K.bmW.phiMx, 2)} kN·m, φV ${fx(K.bmW.phiVx, 1)} kN → ${fx(K.uBeam, 3)}`],
  }));
  checks.push(check("Gangway", "Plan bracing in the deck", K.uBrace, 1, {
    src: alu ? "AS/NZS 1664.1 Cl 3.4.7, 7.2" : "AS 4100 Cl 6.3.3",
    working: [`Wind shear at the ends V = wL/2 = ${fx(K.Vlat, 2)} kN; one diagonal per end panel, ${fx(K.lpb, 2)} m long: N* = V·l/w = ${fx(K.Npb, 2)} kN`, `${K.pb.desc}: φNt ${fx(K.pb.phiNt, 1)} kN, φNc ${fx(K.pb.phiNc, 1)} kN`],
  }));
  checks.push(check("Gangway", "Live load deflection", D.dLive, L / C.GANGWAY_SLS.deflection, {
    unit: "m", src: C.GANGWAY_SLS.src,
    working: [`Stiffness method on the truss with every member's area (chords, posts and diagonals all strain): δ = ${fx(D.dLive * 1000, 1)} mm under Q`, `≤ L/${C.GANGWAY_SLS.deflection} = ${fx((L / C.GANGWAY_SLS.deflection) * 1000, 1)} mm`],
  }));
  checks.push(check("Gangway", "First vertical frequency", f1, C.GANGWAY_SLS.frequency, {
    unit: "Hz", sense: "min", src: C.GANGWAY_SLS.src,
    working: [`Effective EI from the truss deflection: 5qL⁴/384δ = ${fx(D.EIeff, 0)} kN·m² (both trusses)`, `f1 = (π/2L²)√(EI/m), m = ${fx((Gk * w / G) * 1000, 0)} kg/m → ${fx(f1, 2)} Hz`],
  }));
  checks.push(check("Gangway", "Dead load allowed covers the self-weight", sw.kPa, Gk, {
    unit: "kPa", src: "AS/NZS 1170.0; members as designed",
    working: [`Members, deck planks and 0.10 kPa fittings: ${fx(sw.kgPerM, 1)} kg/m → ${fx(sw.kPa, 3)} kPa over ${fx(w, 2)} m; design uses ${fx(Gk, 2)} kPa`],
  }));

  }
  // ---------------------------------------------------------------- deck planks
  const U = UNWELDED(), pl = plank;
  const Ipl = 2 * pl.bp * pl.ts * ((pl.d - pl.ts) / 2) ** 2 + (2 * pl.bp * pl.ts ** 3) / 12, Zpl = Ipl / (pl.d / 2);
  const fpl = Math.min(C.ALUMINIUM.phiY * C.ALUMINIUM.fty, plateStress((pl.pitch - pl.ts) / pl.ts, U).phiF);
  const phiMpl = (fpl * Zpl) / 1e6, bpm = pl.bp / 1000;
  const Mpl = Math.max(1.2 * pl.kPa * bpm * a * a / 8 + (1.5 * P * a) / 4, ((1.2 * pl.kPa + 1.5 * Q) * bpm * a * a) / 8);
  const dPl = (P * 1e3 * (a * 1000) ** 3) / (48 * C.ALUMINIUM.E * Ipl) / 1000;
  checks.push(check("Gangway", "Deck planks: bending between cross beams", Mpl, phiMpl, {
    unit: "kN·m", src: "AS/NZS 1664.1 Cl 3.4.2, 3.4.16 (unwelded extrusion)",
    working: [`Extruded ${alu ? matName : "6061-T6"} plank ${pl.d} mm deep, ${pl.ts} mm skins, webs at ${pl.pitch} mm; one ${pl.bp} mm plank takes the whole ${P} kN`,
      `I = ${fx(Ipl / 1e6, 3)} × 10⁶ mm⁴ (skins only), Z = ${fx(Zpl / 1e3, 1)} × 10³ mm³; skin b/t ${fx((pl.pitch - pl.ts) / pl.ts, 1)} → φF = ${fx(fpl, 0)} MPa, φM = ${fx(phiMpl, 3)} kN·m`,
      `M* = max(1.2G b a²/8 + 1.5P a/4, (1.2G + 1.5Q) b a²/8) = ${fx(Mpl, 3)} kN·m over ${fx(a, 3)} m`],
  }));
  checks.push(check("Gangway", "Deck planks: deflection under the point load", dPl, a / C.GANGWAY_SLS.deflection, {
    unit: "m", src: C.GANGWAY_SLS.src, working: [`δ = P a³ / 48EI = ${fx(dPl * 1000, 2)} mm ≤ a/${C.GANGWAY_SLS.deflection} = ${fx((a / C.GANGWAY_SLS.deflection) * 1000, 1)} mm`],
  }));

  // ---------------------------------------------------------------- joints
  const joints = {};
  if (useBeam) {
    const pw = boxWeld(sel.post[0], sel.post[1], { M: beamR.Mpost, V: 1.5 * HR.horizontal * a }), wP = weldFor(pw.f, sel.post[2]);
    joints.post = { ...pw, weld: wP };
    checks.push(check("Gangway", "Post base welds", pw.f, wP.perMm, { unit: "kN/mm", src: alu ? "AS/NZS 1664.1 Cl 7.3" : C.STEEL_WELD.src, working: [`M* ${fx(beamR.Mpost, 3)} kN·m on ${sel.post[0]} × ${sel.post[1]}: ${fx(pw.f, 4)} kN/mm ≤ ${wP.leg} mm fillet ${fx(wP.perMm, 4)} kN/mm`] }));
  } else if (welded) {
    const bd = sel.diag[1], Lw = 2 * bd + (2 * bd) / T.sinT, Nd = Math.max(T.F.diagonal.t, T.F.diagonal.c);
    const fD = Nd / Lw, wD = weldFor(fD, sel.diag[2]);
    joints.diagonal = { Lw, f: fD, weld: wD };
    checks.push(check("Gangway", "Diagonal end welds", fD, wD.perMm, {
      unit: "kN/mm", src: alu ? "AS/NZS 1664.1 Cl 7.3 (filler 5356)" : C.STEEL_WELD.src,
      working: [`All round the diagonal: ${fx(Lw, 0)} mm (2b + 2b/sin θ); N* = ${fx(Nd, 2)} kN → ${fx(fD, 4)} kN/mm; leg no larger than the ${sel.diag[2]} mm wall`, alu ? `${wD.leg} mm fillet, 5356 filler: φ Fsw × throat = ${fx(wD.metal, 4)} kN/mm; base metal φ Fsuw × leg = ${fx(wD.base, 4)} kN/mm` : `${wD.leg} mm fillet: φvw = ${fx(wD.perMm, 4)} kN/mm`],
    }));
    const pw = boxWeld(sel.post[0], sel.post[1], { N: T.F.post.c, M: K.Mend, V: K.Fu + K.Hrail }), wP = weldFor(pw.f, Math.min(sel.post[2], sel.beam[2]));
    joints.post = { ...pw, weld: wP };
    checks.push(check("Gangway", "Post base welds (U-frame moment)", pw.f, wP.perMm, {
      unit: "kN/mm", src: alu ? "AS/NZS 1664.1 Cl 7.3" : C.STEEL_WELD.src,
      working: [`Weld all round the post ${sel.post[0]} × ${sel.post[1]}: Zw = bh + h²/3 = ${fx(pw.Zw, 0)} mm², length ${fx(pw.Lw, 0)} mm`, `N*/Lw + M*/Zw = ${fx(pw.fn, 4)} kN/mm, V*/2h = ${fx(pw.fv, 4)} kN/mm → resultant ${fx(pw.f, 4)} kN/mm; ${wP.leg} mm fillet ${fx(wP.perMm, 4)} kN/mm`],
    }));
    const bw = boxWeld(sel.beam[0], sel.beam[1], { M: K.Mend, V: K.Vdeck }), wB = weldFor(bw.f, Math.min(sel.beam[2], sel.post[2]));
    joints.beam = { ...bw, weld: wB };
    checks.push(check("Gangway", "Cross beam end welds", bw.f, wB.perMm, {
      unit: "kN/mm", src: alu ? "AS/NZS 1664.1 Cl 7.3" : C.STEEL_WELD.src,
      working: [`Weld all round the beam end ${sel.beam[0]} × ${sel.beam[1]}: M* ${fx(K.Mend, 3)} kN·m, V* ${fx(K.Vdeck, 2)} kN → ${fx(bw.f, 4)} kN/mm; ${wB.leg} mm fillet ${fx(wB.perMm, 4)} kN/mm`],
    }));
  } else {
    const Nd = Math.max(T.F.diagonal.t, T.F.diagonal.c), bolt = boltCapacity(16, "A4-70"), nb = Math.max(1, Math.ceil(Nd / (2 * bolt.phiVf)));
    joints.bolted = { Nd, bolt, nb };
    checks.push(check("Gangway", "Diagonal end bolts (double shear)", Nd, nb * 2 * bolt.phiVf, {
      unit: "kN", src: C.BOLT.src, working: [`${nb} × M16 A4-70 through gusset plates each end, two shear planes: ${nb} × 2 × ${fx(bolt.phiVf, 1)} kN`],
    }));
  }

  // ---------------------------------------------------------------- hinge at the shore, rollers on the pontoon
  const V = T.reac, Hf = C.GANGWAY_ROLLER.mu * V, Hlat = (K.wLat * L) / 2 / 2;
  const Fpin = Math.hypot(V, Hf);
  const lugT = alu ? [12, 16, 20, 25, 30] : [10, 12, 16, 20, 25];
  let hinge = null;
  for (const tl of lugT) {
    const pin = sizePin(Fpin, { b: tl, c: 12, g: 3 });
    const d = pin.d, R = d + 20, dh = d + 2;
    let lugU;
    if (alu) {
      const A = C.ALUMINIUM;
      const bear = (A.phiU * A.bearingPin * A.ftuw * d * tl) / 1e3, net = (A.phiU * A.ftuw * 2 * (R - dh / 2) * tl) / 1e3, shear = (A.phiU * A.fsuw * 2 * (R - dh / 2) * tl) / 1e3;
      lugU = { bear, net, shear, phi: Math.min(bear, net, shear) };
    } else lugU = plateOnPin(Fpin, { d, t: tl, R, fu: 430 });
    const clevis = plateOnPin(Fpin / 2, { d, t: 12, R, fu: 410 });
    const lw = lugWeld(2 * R + 40, R + 10, { H: Hf, V }), wL = weldFor(lw.f, tl); // lugs welded to the gangway's end plate
    hinge = { V, Hf, Hlat, F: Fpin, pin, lugT: tl, R, lug: lugU, clevis, weld: { ...lw, weld: wL } };
    if (pin.u <= 1 && Fpin <= lugU.phi && clevis.u <= 1 && lw.f <= wL.perMm) break;
  }
  const anchor = sizeRod(((Hlat * (hinge.R + 60)) / 1000) / 0.2 / 2, Math.hypot(Hf, Hlat) / 4, "A4-70");
  hinge.anchor = anchor;
  checks.push(check("Gangway", "Hinge pin, lugs and welds (shore end)", Math.max(hinge.pin.u, Fpin / hinge.lug.phi, hinge.clevis.u, hinge.weld.f / hinge.weld.weld.perMm), 1, {
    src: `${C.PIN.src}; ${alu ? "AS/NZS 1664.1 Cl 3.4.5, 7.2, 7.3" : "AS 4100 Cl 9.2.2.4, 9.7.3.10"}`,
    working: [
      `Each truss: V* = ${fx(V, 2)} kN (largest support reaction), friction from the seized roller μ ${C.GANGWAY_ROLLER.mu} → H* = ${fx(Hf, 2)} kN; pin F* = √(V² + H²) = ${fx(Fpin, 2)} kN; wind sideways ${fx(Hlat, 2)} kN per hinge into the clevis faces`,
      `Pin Ø${hinge.pin.d} A4-70 in double shear: φVf = ${fx(hinge.pin.phiV, 1)} kN; bending M = F(b + 2c + 4g)/8 = ${fx(hinge.pin.M, 3)} kN·m ≤ φM ${fx(hinge.pin.phiM, 3)} kN·m`,
      `${alu ? `Aluminium lug ${hinge.lugT} mm welded to the bottom chord (HAZ values): bearing φu 1.5 Ftuw d t = ${fx(hinge.lug.bear, 1)} kN, net section ${fx(hinge.lug.net, 1)} kN, shear-out ${fx(hinge.lug.shear, 1)} kN` : `Steel lug ${hinge.lugT} mm: bearing ${fx(hinge.lug.bearing, 1)} kN, tear-out ${fx(hinge.lug.tear, 1)} kN, net ${fx(hinge.lug.net, 1)} kN`}; edge radius ${hinge.R} mm`,
      `Clevis 2 × 12 mm galvanised plate on the abutment: φ = ${fx(hinge.clevis.phi, 1)} kN each for F/2`,
      `Lug weld 2 × ${fx(hinge.weld.L, 0)} mm, pin ${fx(hinge.weld.e, 0)} mm above it: ${fx(hinge.weld.f, 4)} kN/mm ≤ ${hinge.weld.weld.leg} mm fillet ${fx(hinge.weld.weld.perMm, 4)} kN/mm`,
      `Clevis base: 4 × M${anchor.d} ${anchor.name} into the abutment (shear √(H² + Hw²)/4, tension from the side wind)`,
    ],
  }));
  // rollers
  const Vs = T.reacSLS, wheels = [10, 15, 20, 30, 40, 60, 80, 120];
  const wheelWLL = wheels.find((x) => x >= Vs) || wheels.at(-1);
  const axle = sizePin(V, { b: 80, c: hinge.lugT, g: 3 });
  const lv = env.levels || {}, deck = (lvl) => lvl + floats.walkway.freeboardDL, land = +p.layout.gangwayLanding;
  const runs = ["LAT", "HAT", "MAX"].filter((k) => Number.isFinite(lv[k])).map((k) => { const rise = Math.abs(land - deck(lv[k])); return { k, rise, run: Math.sqrt(Math.max(0, L * L - rise * rise)) }; });
  const travel = runs.length ? Math.max(...runs.map((r) => r.run)) - Math.min(...runs.map((r) => r.run)) : 0;
  const sway = 2 * (+p.connections?.guideGap || 0.05);
  const runway = travel + sway + 2 * C.GANGWAY_ROLLER.margin + 0.2;
  const rollers = { V, Vs, wheelWLL, axle, travel, sway, runway, runs };
  checks.push(check("Gangway", "Roller axles and wheels (landing end)", Math.max(axle.u, Vs / wheelWLL), 1, {
    src: `${C.PIN.src}; wheel working load to the supplier's rating`,
    working: [`Each truss: V* = ${fx(V, 2)} kN (ULS), ${fx(Vs, 2)} kN in service (G + Q)`, `Axle Ø${axle.d} A4-70 in double shear through ${hinge.lugT} mm side plates, 80 mm wheel: φVf ${fx(axle.phiV, 1)} kN, M ${fx(axle.M, 3)} ≤ φM ${fx(axle.phiM, 3)} kN·m`, `Wheel (UHMWPE or polyurethane on a stainless runway): working load at least ${wheelWLL} kN`],
  }));
  checks.push(check("Gangway", "Roller runway fits on the landing pontoon", runway, lay.moduleL - 1.0, {
    unit: "m", src: "Geometry: the gangway toe must stay on its runway at every water level",
    working: [...runs.map((r) => `${r.k}: rise ${fx(r.rise, 2)} m → plan length ${fx(r.run, 3)} m`), `Roller travel ${fx(travel, 3)} m + pontoon sway ${fx(sway, 2)} m (guide clearance both ways) + 2 × ${C.GANGWAY_ROLLER.margin} m + wheel 0.2 m = ${fx(runway, 2)} m`, `Landing module ${fx(lay.moduleL, 1)} m less 1.0 m for the toe plate and edge`],
  }));

  // ---------------------------------------------------------------- the landing pontoon (as before, with the designed dead load)
  const walk = floats.walkway;
  const acc = C.floatLoads(p);
  const qGt = Gk * w, qF = acc.flotation * w, R = ((qGt + qF) * L) / 2;
  const landingAt = (B, kind = p.type, D = null) => {
    const base = kind === p.type ? p.section : sectionDefaults("concrete");
    const sec = B === lay.walkW && kind === p.type && D === null ? walk.sec : section(kind, D === null ? base : { ...base, D }, B);
    const ini = initial(sec.rects, sec.w, sec.zg, gw * sec.cover);
    const kW = gw * sec.cover * waterplane(sec.rects, ini.T).b;
    const qf = acc.flotation * B;
    const r = beamWinkler({ L: lay.moduleL, EI: sec.EI, k: kW, n: 60 }, [{ x: 0, P: R }], () => qf);
    return { B, kind, sec, T: ini.T, kW, qf, sink: r.w[0], top: sec.top - ini.T - r.w[0], deeper: D !== null };
  };
  const givenW = +p.gangway.landingWidth > 0;
  const widen = (kind, Bmax, D = null) => {
    let l = landingAt(lay.walkW, kind, D);
    while (l.top < C.FREEBOARD.reserve && l.B < Bmax) l = landingAt(Math.round((l.B + 0.1) * 10) / 10, kind, D);
    return l;
  };
  // a heavy crowd sinks the landing however wide it is: then a deeper landing module (box sections), up to 2.5 m
  const deepen = (kind) => {
    const base = kind === p.type ? p.section : sectionDefaults("concrete");
    if (!(kind === "concrete" || kind === "attenuator" || (kind === "steel" && (base.form || "box") === "box"))) return null;
    for (let D = Math.round(((+base.D || 1) + 0.1) * 10) / 10; D <= 2.5 + 1e-9; D = Math.round((D + 0.1) * 10) / 10) {
      const l = widen(kind, Math.max(lay.walkW, 4), D);
      if (l.top >= C.FREEBOARD.reserve) return l;
    }
    return null;
  };
  let landR;
  if (givenW) landR = landingAt(+p.gangway.landingWidth, p.gangway.landingKind || p.type);
  else {
    landR = widen(p.type, 8);
    if (landR.top < C.FREEBOARD.reserve && p.type !== "concrete" && p.type !== "attenuator") landR = widen("concrete", 8);
    if (landR.top < C.FREEBOARD.reserve) landR = deepen(p.type) || deepen("concrete") || landR;
  }
  checks.push(check("Gangway", "Flotation reserve at the landing", landR.top, C.FREEBOARD.reserve, {
    unit: "m", sense: "min", src: "AS 3962 Cl 4.7.1(b) with the gangway reaction (Cl 4.5)",
    working: [
      `Reaction on the pontoon end with the flotation load on the gangway (Cl 4.7.3): R = (G + ${acc.flotation} kPa × w)·L/2 = (${fx(qGt, 2)} + ${fx(qF, 2)}) × ${fx(L, 2)} / 2 = ${fx(R, 2)} kN`,
      `${landR.kind !== p.type ? "Concrete landing pontoon" : "Landing module"}${landR.deeper ? ` ${fx(landR.sec.D, 2)} m deep (deepened: a crowd sinks a wider module as much)` : ""} ${fx(landR.B, 1)} m wide${landR.B > lay.walkW ? ` (walkway ${fx(lay.walkW, 1)} m, widened${givenW ? "" : " until it keeps the reserve"})` : ""} × ${fx(lay.moduleL, 1)} m: draft ${fx(landR.T, 4)} m, k = ${fx(landR.kW, 1)} kN/m², EI ${fx(landR.sec.EI, 0)} kN·m²`,
      `On the water with the flotation load ${fx(landR.qf, 2)} kN/m and R at its end: end sinkage ${fx(landR.sink * 1000, 1)} mm`,
      `Top of flotation at the landing: ${fx(landR.sec.top, 3)} − ${fx(landR.T, 4)} − ${fx(landR.sink, 4)} = ${fx(landR.top, 4)} m`,
    ],
  }));

  const memberRow = (role, s, Nstar, u, count, length, capTxt) => ({ role, section: s, desc: (alu ? aluRHS(...s) : steelRHS(...s)).desc, N: Nstar, u, count, length, cap: capTxt });
  const members = useBeam ? [
    memberRow("Stringers", sel.stringer, beamR.Mx, beamR.u, 2, L, `M* ${fx(beamR.Mx, 1)} kN·m`),
    memberRow("Posts", sel.post, 0, beamR.Mpost / cap(sel.post, { welded: "ends" }).phiMx, 2 * (n + 1), beamR.RAIL, `M* ${fx(beamR.Mpost, 2)} kN·m`),
    memberRow("Cross beams", sel.beam, beamR.Mdeck, (beamR.Mdeck + beamR.Mpost) / cap(sel.beam, {}).phiMx, n + 1, w, `M* ${fx(beamR.Mdeck + beamR.Mpost, 2)} kN·m`),
  ] : [
    memberRow("Top chords (handrails)", sel.chord, T.F.top.c, K.uTop, 2, L, `φNc ${fx(K.tcap.phiNc, 0)} kN, le ${fx(K.leU / 1000, 2)} m`),
    memberRow("Bottom chords", sel.chord, K.Nbt, K.uBot, 2, L, `φNt ${fx(K.bc.phiNt, 0)} kN`),
    memberRow("Posts", sel.post, T.F.post.c, K.uPost, 2 * (n + 1), h, `M* ${fx(K.Mend, 2)} kN·m`),
    memberRow("Diagonals", sel.diag, Math.max(T.F.diagonal.t, T.F.diagonal.c), K.uDiag, 2 * n, T.ld, `φNt ${fx(K.dg.phiNt, 0)} / φNc ${fx(K.dg.phiNc, 0)} kN`),
    memberRow("Cross beams", sel.beam, K.Mdeck + K.Mend, K.uBeam, n + 1, w, `M* ${fx(K.Mdeck + K.Mend, 2)} kN·m`),
    memberRow("Plan bracing", sel.brace, K.Npb, K.uBrace, 4, K.lpb, `N* ${fx(K.Npb, 1)} kN`),
  ];
  const chord = alu ? aluRHS(...sel.chord) : steelRHS(...sel.chord);
  return {
    type: useBeam ? "beam" : "truss", beam: useBeam ? { stringer: sel.stringer, rail: beamR.RAIL } : null, alloy: alu ? matName : null,
    checks, auto: !(+g.chord > 0), L, w, h, n, a, alu, welded, G: Gk, sw, Nchord, phiNt: useBeam ? null : K.bc.phiNt, phiNc: useBeam ? null : K.tcap.phiNc,
    dLive: D.dLive, f1, R, sink: landR.sink, desc, chord: { ...chord, b: sel.chord[0], t: sel.chord[2] }, sel, members, K, T: { F: T.F, reac: T.reac, reacSLS: T.reacSLS, ld: T.ld },
    truss: useBeam ? null : { nodes: T.tr.nodes, mem: T.tr.mem }, plank: { ...pl, Mpl, phiMpl }, joints, hinge, rollers,
    landing: { B: landR.B, kind: landR.kind, top: landR.top, sec: landR.sec, T: landR.T, D: landR.sec.D, deeper: !!landR.deeper },
  };
}
