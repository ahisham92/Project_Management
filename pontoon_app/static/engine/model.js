// The physical pontoon: its cross-section, weight, centre of gravity and stiffness,
// built from the few numbers the page asks for. Four kinds:
//
//   concrete    reinforced concrete shell with a polystyrene (EPS) core
//   framed      aluminium, steel or timber frame and deck on HDPE float modules
//   modular     interlocking HDPE cubes (the cube is both float and deck)
//   attenuator  deep, heavy concrete pontoon that also breaks waves
//
// Everything is per metre of pontoon unless stated. kN, m, kPa, t.

import { CONCRETE } from "./codes.js";

export const KIND_NAMES = {
  concrete: "Concrete (EPS-cored)",
  framed: "Framed on HDPE floats",
  modular: "Modular HDPE cubes",
  attenuator: "Concrete wave attenuator",
  steel: "Steel box or tube pontoon",
};
export const STEEL_KN = 77.0; // kN/m³

/** Typical self-weights (kPa) of framed systems; replace with the supplier's figures. */
export const FRAME_KPA = { aluminium: 0.25, steel: 0.45, timber: 0.35 };
export const DECK_KPA = { timber: 0.35, composite: 0.25, aluminium: 0.15, concrete: 1.20 };
export const FRAME_E = { aluminium: 70000, steel: 200000, timber: 12000 }; // MPa
export const EPS_DENSITY = 0.20;   // kN/m³ (≈ 20 kg/m³ EPS)
export const HDPE_FLOAT_KPA = 0.12; // rotomoulded shell + EPS fill, per m² of float plan

/**
 * Section for a pontoon of deck width B. Returns:
 *   rects   buoyant rectangles (y0,y1,z0,z1) in the section frame (z up from the float underside)
 *   cover   fraction of the length that the rectangles are present (1 for a continuous hull)
 *   top     z of the top of the flotation (for the 50 mm reserve), deck z
 *   w       self weight per metre (kN/m) and zg its centre of gravity
 *   EI      longitudinal flexural rigidity (kN·m²)
 *   mass    t/m
 *   parts   for the drawing and the IFC export
 */
export function section(kind, s, B) {
  const sdl = +s.sdl || 0; // superimposed dead load: walers, fenders, services, cleats (kPa)
  if (kind === "concrete" || kind === "attenuator") {
    const D = +s.D, tw = +s.wall, td = +s.deck, tb = +s.base, gc = +s.density || 24.5;
    const ballast = kind === "attenuator" ? +s.ballast || 0 : 0; // concrete ballast in the base (m)
    const area = B * D, voidB = B - 2 * tw, voidD = D - td - tb - ballast;
    const concA = area - Math.max(0, voidB) * Math.max(0, voidD);
    // centroid of the concrete (deck slab, base slab + ballast, two walls)
    const parts = [
      { a: B * td, z: D - td / 2 }, { a: B * (tb + ballast), z: (tb + ballast) / 2 },
      { a: 2 * tw * voidD, z: tb + ballast + voidD / 2 },
    ];
    const zc = parts.reduce((t, p) => t + p.a * p.z, 0) / concA;
    const wc = concA * gc, we = voidB * voidD * EPS_DENSITY, ws = sdl * B;
    const w = wc + we + ws;
    const zg = (wc * zc + we * (tb + ballast + voidD / 2) + ws * (D + 0.05)) / w;
    // longitudinal stiffness: the thin-walled box, uncracked, Ec from AS 3600 Cl 3.1.2
    const fc = +s.fc || 40, Ec = CONCRETE.Ec(fc); // MPa, AS 3600 Table 3.1.2
    const I = boxI(B, D, tw, td, tb + ballast);
    return {
      rects: [{ y0: -B / 2, y1: B / 2, z0: 0, z1: D }], cover: 1, top: D, deck: D, w, zg,
      EI: Ec * 1000 * I, Ec, I, mass: w / 9.80665, D, B,
      parts: { kind, B, D, tw, td, tb: tb + ballast, concA, voidB, voidD, zc },
      breakdown: [["Concrete shell", wc], ["EPS core", we], ["Fittings and services", ws]],
    };
  }
  if (kind === "steel" && (s.form || "box") === "box") {
    // welded steel box: deck, bottom and side plates (mm), stiffeners and bulkheads as a share of the plate weight
    const D = +s.D || 0.7, td = (+s.plateDeck || 6) / 1000, tb = (+s.plateBottom || 8) / 1000, ts = (+s.plateSide || 6) / 1000;
    const kst = 1 + (+s.stiffenerShare >= 0 && s.stiffenerShare !== null && s.stiffenerShare !== "" ? +s.stiffenerShare : 0.3);
    const wd = B * td * STEEL_KN * kst, wb = B * tb * STEEL_KN * kst, wsd = 2 * D * ts * STEEL_KN * kst;
    const we = s.fill === "air" ? 0 : (B - 2 * ts) * (D - td - tb) * EPS_DENSITY, ws = sdl * B;
    const w = wd + wb + wsd + we + ws;
    const zg = (wd * (D - td / 2) + wb * (tb / 2) + wsd * (D / 2) + we * (D / 2) + ws * (D + 0.05)) / w;
    const I = boxI(B, D, ts, td, tb);
    return {
      rects: [{ y0: -B / 2, y1: B / 2, z0: 0, z1: D }], cover: 1, top: D, deck: D, w, zg, EI: 200000 * 1000 * I, I, mass: w / 9.80665, D, B,
      parts: { kind: "steel", form: "box", B, D, td, tb, ts, kst, fill: s.fill || "eps" },
      breakdown: [["Steel plates", (wd + wb + wsd) / kst], ["Stiffeners and bulkheads", ((wd + wb + wsd) * (kst - 1)) / kst], ...(we ? [["EPS fill", we]] : []), ["Fittings and services", ws]],
    };
  }
  if (kind === "steel") {
    // steel tube floats along the pontoon under a steel frame and deck; each circle as horizontal slices of equal area
    const nt = Math.max(1, Math.round(+s.tubes || 2)), Dt = +s.tubeD || 0.9, tt = (+s.tubeT || 8) / 1000;
    const frameH = +s.frameH || 0.25, deckT = 0.04, R = Dt / 2;
    const ys = nt === 1 ? [0] : Array.from({ length: nt }, (_, i) => -B / 2 + R + (i * (B - Dt)) / (nt - 1));
    const seg = (z) => { const c = Math.max(-R, Math.min(R, z - R)); return R * R * Math.asin(c / R) + c * Math.sqrt(R * R - c * c); }; // area below z, less a constant
    const N = 16, rects = [];
    for (const yc of ys) for (let i = 0; i < N; i++) {
      const z0 = (i * Dt) / N, z1 = ((i + 1) * Dt) / N, wdt = (seg(z1) - seg(z0)) / (z1 - z0);
      rects.push({ y0: yc - wdt / 2, y1: yc + wdt / 2, z0, z1 });
    }
    const wt = nt * Math.PI * Dt * tt * STEEL_KN * 1.1; // ring stiffeners and end caps 10 %
    const wfr = FRAME_KPA.steel * B, wd = (DECK_KPA[s.deck] ?? 0.35) * B, ws = sdl * B;
    const w = wt + wfr + wd + ws, deck = Dt + frameH + deckT;
    const zg = (wt * R + wfr * (Dt + frameH / 2) + wd * (deck - deckT / 2) + ws * (deck + 0.05)) / w;
    const I = nt * (Math.PI / 8) * Dt ** 3 * tt;
    return {
      rects, cover: 1, top: Dt, deck, w, zg, EI: 200000 * 1000 * I, I, mass: w / 9.80665, D: deck, B,
      parts: { kind: "steel", form: "tubes", B, nt, Dt, tt, ys, frameH, deckT, deckType: s.deck || "timber" },
      breakdown: [[`Steel tubes (${nt} × Ø${Math.round(Dt * 1000)})`, wt], ["Steel frame", wfr], [`${cap(s.deck || "timber")} deck`, wd], ["Fittings and services", ws]],
    };
  }
  if (kind === "modular") {
    // one or two layers of interlocked cubes; ballast (kPa) sits low in the bottom layer
    const layers = +s.layers === 2 ? 2 : 1;
    const h1 = +s.cube || 0.4, h = h1 * layers, kg = +s.cubeMass || 7, side = 0.5;
    const ballast = Math.max(0, +s.ballast || 0);
    const wcube = (layers * kg * 9.80665) / 1000 / (side * side); // kPa
    const w = (wcube + sdl + ballast) * B;
    const zg = (wcube * B * h / 2 + ballast * B * Math.min(0.1, h1 / 4) + sdl * B * (h + 0.05)) / w;
    // interlocked cubes act as a flexible mat; the connecting lugs carry little bending. Two layers
    // pinned at two levels act as a couple: stiffness taken as layers² × the single mat (estimate).
    const EI = +s.matEI || 200 * B * layers * layers; // kN·m² per pontoon (supplier figure preferred)
    const breakdown = [[layers === 2 ? "HDPE cubes, two layers" : "HDPE cubes", wcube * B], ["Fittings and services", sdl * B]];
    if (ballast > 0) breakdown.push(["Ballast", ballast * B]);
    return {
      rects: [{ y0: -B / 2, y1: B / 2, z0: 0, z1: h }], cover: 1, top: h, deck: h, w, zg, EI, mass: w / 9.80665, D: h, B,
      parts: { kind, B, D: h, side, layers, cube: h1, ballast },
      breakdown,
    };
  }
  // framed: floats under a frame and deck
  const fh = +s.floatH || 0.5, nf = Math.max(1, Math.round(+s.floats || 2));
  // floats share the width less 50 mm at each edge unless a module width is given; they cannot overlap
  const fw = Math.min(+s.floatW > 0 ? +s.floatW : (B - 0.1) / nf, B / nf);
  const cover = Math.min(1, Math.max(0.1, +s.cover || 0.85));
  const frameH = +s.frameH || 0.3, deckT = 0.04;
  // floats spread evenly across the width, outer floats flush with the frame edge
  const gap = nf > 1 ? (B - nf * fw) / (nf - 1) : 0;
  const rects = Array.from({ length: nf }, (_, i) => {
    const y0 = nf === 1 ? -fw / 2 : -B / 2 + i * (fw + gap);
    return { y0, y1: y0 + fw, z0: 0, z1: fh };
  });
  const wf = HDPE_FLOAT_KPA * nf * fw * cover, wfr = (FRAME_KPA[s.frame] ?? 0.25) * B, wd = (DECK_KPA[s.deck] ?? 0.35) * B, ws = sdl * B;
  const w = wf + wfr + wd + ws;
  const deck = fh + frameH + deckT;
  const zg = (wf * fh / 2 + wfr * (fh + frameH / 2) + wd * (deck - deckT / 2) + ws * (deck + 0.05)) / w;
  const Ef = FRAME_E[s.frame] || 70000;
  // two longitudinal edge members (stringers/walers) of the frame govern the stiffness
  const Iframe = +s.frameI || 2 * 2.0e-5; // m⁴, two 200 mm deep aluminium stringers ≈ 20e6 mm⁴ each
  return {
    rects, cover, top: fh, deck, w, zg, EI: Ef * 1000 * Iframe, mass: w / 9.80665, D: deck, B,
    parts: { kind, B, fh, fw, nf, frameH, deckT, gap, frame: s.frame, deckType: s.deck },
    breakdown: [["HDPE floats", wf], [`${cap(s.frame || "aluminium")} frame`, wfr], [`${cap(s.deck || "timber")} deck`, wd], ["Fittings and services", ws]],
  };
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** Second moment of area of a closed rectangular box about its own centroid (m⁴). */
export function boxI(B, D, tw, tt, tb) {
  const parts = [
    { b: B, h: tt, z: D - tt / 2 }, { b: B, h: tb, z: tb / 2 }, { b: 2 * tw, h: D - tt - tb, z: tb + (D - tt - tb) / 2 },
  ];
  const A = parts.reduce((t, p) => t + p.b * p.h, 0);
  const zc = parts.reduce((t, p) => t + p.b * p.h * p.z, 0) / A;
  return parts.reduce((t, p) => t + (p.b * p.h ** 3) / 12 + p.b * p.h * (p.z - zc) ** 2, 0);
}
