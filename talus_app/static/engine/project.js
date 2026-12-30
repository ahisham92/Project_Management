// Talus — from a few inputs to the analysis models of every load case.
//
// The user picks a kind of slope and gives the handful of numbers that define it.
// Everything else (extents, layering, water lines, search limits, load cases and
// their targets) is laid out here. Coordinates are the user's: x to the right,
// y up (levels in m); the engine turns the slope round itself when it must.

import { soilFrom, asMaterial, PRESETS } from "./materials.js";
import { lower, upper, flat, yAt } from "./geometry.js";
import { flowNet } from "./seep.js";
import { wedge } from "./wedge.js";
import { rockArmour, accropode, concreteUnit, godaHs, toe, runup, overtopping, damageLevels, COEFFS } from "./armour.js";

export const GROUND_S = { A: 1.0, B: 1.2, C: 1.15, D: 1.35, E: 1.4 };

export const BASES = {
  fos: {
    name: "Global factor of safety (USACE EM 1110-2-1902)",
    targets: { static: 1.5, short: 1.3, transient: 1.2, seismic: 1.1 },
    factors: { tanphi: 1, c: 1, su: 1, variable: 1 },
  },
  ec7: {
    name: "Eurocode 7 DA1-C2 / DA3 (M2 factors), EN 1998-5 for seismic",
    targets: { static: 1.0, short: 1.0, transient: 1.0, seismic: 1.0 },
    factors: { tanphi: 1.25, c: 1.25, su: 1.4, variable: 1.3, permanent: 1 },
  },
  // DA1-C1 (A1 + M1 + R1): external permanent loads × 1.35 and variable × 1.5, strengths as
  // measured; the weight of the ground is one source and stays × 1.0 (EN 1997-1 2.4.2(9) note)
  ec7c1: {
    name: "Eurocode 7 DA1-C1 (A1 + M1): loads factored, strengths unfactored",
    targets: { static: 1.0, short: 1.0, transient: 1.0, seismic: 1.0 },
    factors: { tanphi: 1, c: 1, su: 1, variable: 1.5, permanent: 1.35 },
  },
  // DA2* (A1 + M1 + R2): the A1 loads, and the resistance of the ground divided by γR;e = 1.1
  ec7da2: {
    name: "Eurocode 7 DA2* (A1 + M1 + R2, γR;e = 1.1)",
    targets: { static: 1.1, short: 1.1, transient: 1.1, seismic: 1.0 },
    factors: { tanphi: 1, c: 1, su: 1, variable: 1.5, permanent: 1.35 },
  },
  custom: {
    name: "Own partial factors",
    targets: { static: 1.0, short: 1.0, transient: 1.0, seismic: 1.0 },
    factors: { tanphi: 1, c: 1, su: 1, variable: 1, permanent: 1 },
  },
};

export const DEFAULTS = {
  cut: {
    type: "cut", name: "Cut slope",
    geom: { H: 6, cot: 2.5, base: 6, berms: { on: false, rows: [] } },
    soil: { preset: "firmClay" },
    lower: { on: false, depth: 5, preset: "stiffClay" },
    water: { on: true, back: 3, front: 0 },
    load: { q: 10, setback: 1, width: 10 },
    nails: { on: false, type: "nail", rows: 4, length: 8, angle: 15, T: 60, qb: 40, bond: 4 },
    piles: { on: false, x: 3, length: 12, Vp: 300, spacing: 2 },
    seismic: { on: true, ag: 0.15, ground: "B" },
    design: { basis: "fos", method: "mp", targets: null },
    wedge: { on: false, j1: { dip: 50, dir: 130, c: 0, phi: 35 }, j2: { dip: 55, dir: 230, c: 0, phi: 35 }, faceDir: 180, topDip: 0, gamma: 26, water: 0, T: 0, plunge: 15 },
    advanced: { slices: 40, noncircular: false, crack: 0 },
  },
  embankment: {
    type: "embankment", name: "Embankment",
    geom: { H: 5, cot: 3, crest: 8, base: 6, berms: { on: false, rows: [] } },
    fill: { preset: "fill" },
    soil: { preset: "firmClay" },
    water: { on: true, level: 4, low: 0 },
    load: { q: 10, setback: 0.5, width: 7 },
    grids: { on: false, n: 1, bottom: 0.25, spacing: 0.5, T: 200, Ci: 0.8 },
    construction: { on: false, Bfill: 0.2, Bfound: 0.5 },
    stages: { on: false, ratio: 0.22, rows: [] },
    piles: { on: false, x: 3, length: 12, Vp: 300, spacing: 2 },
    seismic: { on: true, ag: 0.15, ground: "C" },
    design: { basis: "fos", method: "mp", targets: null },
    advanced: { slices: 40, noncircular: false, crack: 0 },
  },
  section: {
    type: "section", name: "Any section",
    // points are typed or pasted as "x, y" lines, left to right
    ground: "0, 11.7\n15, 11.7\n30, 5.7\n34, 5.7\n45.4, 0\n80, 0",
    base: -15,
    layers: [
      { soil: { preset: "sand", name: "Upper" }, top: "" },
      { soil: { preset: "firmClay", name: "Lower" }, top: "0, 6\n80, 6" },
      { soil: { preset: "denseSand", name: "Base" }, top: "0, -7\n80, -7" },
    ],
    water: { mode: "line", line: "0, 9\n15, 9\n45.4, 0\n80, 0", ru: 0, left: 9, right: 0 },
    load: { q: 10, x1: 1, x2: 14 },
    piles: { on: false, x: 38, length: 15, Vp: 300, spacing: 2 },
    seismic: { on: true, ag: 0.15, ground: "B" },
    wedge: { on: false, j1: { dip: 50, dir: 130, c: 0, phi: 35 }, j2: { dip: 55, dir: 230, c: 0, phi: 35 }, faceDir: 180, topDip: 0, gamma: 26, water: 0, T: 0, plunge: 15 },
    design: { basis: "fos", method: "mp", targets: null },
    advanced: { slices: 40, noncircular: false, block: true, crack: 0 },
  },
  revetment: {
    type: "revetment", name: "Rock revetment",
    geom: { crest: 4, toe: -3, cot: 2, berm: 10, base: 6 },
    core: { preset: "rockfill" },
    soil: { preset: "sand" },
    water: { HWL: 1.5, LWL: 0, gw: 10.05 },
    waves: { Hs: 2, Tp: 8, hours: 6, seabed: 0.01, section: "trunk" },
    armour: { type: "rock", rhoR: 2650, rhoC: 2400, rhoW: 1025, P: 0.4, S: null, governing: "max", toeRatio: 0.8 },
    load: { q: 10, setback: 2, width: 8 },
    grids: { on: false, n: 4, bottom: 0.5, spacing: 0.6, T: 60, Ci: 0.8, length: 8 },
    piles: { on: false, x: 16, length: 12, Vp: 300, spacing: 2 },
    seismic: { on: true, ag: 0.15, ground: "C" },
    design: { basis: "fos", method: "mp", targets: null },
    advanced: { slices: 40, noncircular: false, crack: 0 },
  },
};

const num = (v, d) => (v === undefined || v === null || v === "" || !Number.isFinite(+v) ? d : +v);

// the flow net is the slow part of a build: keep the last few
const FLOWS = new Map();
function cachedFlow(model, ends) {
  const key = JSON.stringify([model.ground, model.bottom, model.layers.map((L) => [L.top, L.mat.k, L.mat.kRatio]), ends]);
  if (FLOWS.has(key)) return FLOWS.get(key);
  const r = flowNet(model, ends);
  FLOWS.set(key, r);
  if (FLOWS.size > 6) FLOWS.delete(FLOWS.keys().next().value);
  return r;
}

/** A project with every missing value filled from the defaults of its kind. */
export function complete(p) {
  const d = DEFAULTS[p?.type] || DEFAULTS.cut;
  const out = JSON.parse(JSON.stringify(d));
  const merge = (a, b) => {
    for (const k of Object.keys(b || {})) {
      if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) && a[k] && typeof a[k] === "object") merge(a[k], b[k]);
      else if (b[k] !== undefined) a[k] = b[k];
    }
  };
  merge(out, p || {});
  out.type = d.type;
  return out;
}

// ---------------------------------------------------------------- benched faces

/**
 * The face as benches, listed from the top down as a person enters them:
 * [{ h: height, cot: slope 1:n, berm: width of the berm at its foot }]. The bottom
 * bench's berm is not used. Without berms it is one bench of height H at 1:cot.
 */
export function benchesOf(p) {
  const b = p.geom?.berms;
  if (b?.on && Array.isArray(b.rows) && b.rows.length) {
    return b.rows.map((r) => ({ h: Math.max(0.1, num(r.h, 1)), cot: Math.max(0.01, num(r.cot, 1.5)), berm: Math.max(0, num(r.berm, 0)) }));
  }
  return [{ h: num(p.geom?.H, 8), cot: Math.max(0.01, num(p.geom?.cot, 1.5)), berm: 0 }];
}

/** Height, horizontal run, and the face as offsets from the toe (0, 0) up to the crest. */
export function faceOf(p) {
  const top = benchesOf(p);
  const up = top.slice().reverse();
  const pts = [[0, 0]];
  let x = 0, y = 0;
  up.forEach((r, i) => {
    x += r.h * r.cot; y += r.h;
    pts.push([x, y]);
    const above = up[i + 1];
    if (above && top[top.length - 2 - i].berm > 0) { x += top[top.length - 2 - i].berm; pts.push([x, y]); }
  });
  return { H: y, run: x, pts, benches: top, overallCot: x / y };
}

/** Horizontal distance from the toe to the face at height y. */
function faceX(face, y) {
  const P = face.pts;
  for (let i = 1; i < P.length; i++) {
    const [x0, y0] = P[i - 1], [x1, y1] = P[i];
    if (y1 > y0 && y <= y1 + 1e-9) return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
  }
  return face.run;
}

/**
 * Seismic coefficients: EN 1998-5 4.1.3.3 (kh = 0.5 ag S ST, kv = 0.5 kh), with ST from
 * Annex A, or a kh given directly (a national annex, a site study, Hynes-Griffin and
 * Franklin's 0.5·amax) with kv as a share of it. ag still sets amax for the displacement.
 */
export function seismicCoefficients(p, H, slopeDeg) {
  const s = p.seismic || {};
  if (!s.on) return null;
  const direct = s.mode === "kh" || (s.mode === undefined && num(s.kh, 0) > 0);
  const ag = num(s.ag, 0);
  if (direct ? !(num(s.kh, 0) > 0) : !(ag > 0)) return null;
  const S = s.S ? num(s.S, 1) : GROUND_S[s.ground] ?? 1.2;
  const autoST = slopeDeg > 15 && H > 30 ? 1.2 : 1.0;
  const ST = s.ST && s.ST !== "auto" ? num(s.ST, 1) : autoST;
  const kh = direct ? num(s.kh, 0) : 0.5 * ag * S * ST;
  const kvr = num(s.kvRatio, 0.5);
  const kv = s.kv !== undefined && s.kv !== null && s.kv !== "" ? num(s.kv, 0) : kvr * kh;
  const amax = ag > 0 ? ag * S * ST : null;   // no ag: no displacement estimate
  return { ag, S, ST, autoST, kh, kv, amax, direct,
    basis: direct ? `kh = ${+kh.toFixed(4)} as given, kv = ±${+kvr.toFixed(2)}·kh` : `EN 1998-5 4.1.3.3: kh = 0.5 ag S ST, kv = ±${kvr === 0.5 ? "0.5" : +kvr.toFixed(2)}·kh` };
}

/** Checks that apply to every kind of slope. */
function commonChecks(p, H, warnings) {
  if (p.seismic?.on && p.seismic.mode !== "kh" && !(num(p.seismic.ag, 0) > 0)) warnings.push("The earthquake check is on but ag is 0, so there is no seismic case.");
  if (p.seismic?.on && p.seismic.mode === "kh" && !(num(p.seismic.kh, 0) > 0)) warnings.push("The earthquake check is on but kh is 0, so there is no seismic case.");
  const crack = num(p.advanced?.crack, 0);
  if (crack > 0 && crack >= 0.9 * H) warnings.push(`The tension crack (${crack} m) is about as deep as the slope is high (${+H.toFixed(2)} m): few slip surfaces are left to check.`);
  if (num(p.advanced?.minDepth, 0) > 0 && num(p.advanced.minDepth, 0) >= H) warnings.push(`The minimum slip depth (${p.advanced.minDepth} m) is at least the slope height: only deep surfaces are checked.`);
}

/** A pile row that misses the ground drawn: it would never be cut. */
function pileCheck(p, x, xmin, xmax, warnings) {
  if (p.piles?.on && (x < xmin || x > xmax)) warnings.push("The pile row is outside the model, so no slip surface can cross it. Check its distance.");
}

/** Water in a tension crack, as a share of its depth (0 to 1). */
const crackOf = (p) => ({ depth: Math.max(0, num(p.advanced?.crack, 0)), water: Math.min(1, Math.max(0, num(p.advanced?.crackWater, 0) / 100)) });

function targetsOf(p) {
  const base = BASES[p.design?.basis] || BASES.fos;
  return { ...base.targets, ...(p.design?.targets || {}) };
}

function factorsOf(p) {
  const base = { permanent: 1, ...(BASES[p.design?.basis] || BASES.fos).factors };
  if (p.design?.basis !== "custom") return base;
  const own = p.design.factors || {};
  for (const k of Object.keys(base)) { const v = num(own[k], base[k]); base[k] = v > 0 ? v : base[k]; }
  return base;
}

/** Seismic design situation (EN 1990 6.4.3.4, EN 1998-5 3.1): materials factored, actions not. */
function seismicFactors(p) {
  return { ...factorsOf(p), variable: 1, permanent: 1 };   // the seismic situation is accidental: loads × 1.0
}

/** A row of piles (or a sheet-pile wall) at x: its shear capacity per metre run. */
function pileRow(p, x, ground) {
  if (!p.piles?.on) return [];
  const V = Math.max(0, num(p.piles.Vp, 0)) / Math.max(0.1, num(p.piles.spacing, 1));
  return V > 0 ? [{ kind: "pile", x, y: yAt(ground, x), length: Math.max(0.5, num(p.piles.length, 10)), V }] : [];
}


/**
 * The extra loads of the Loads list: strip loads (kPa over a width) and line loads
 * (kN/m, vertical and horizontal) at a distance from a reference x (the crest edge;
 * x itself on a drawn section). Permanent ones keep their value in every case and are
 * not factored by EC7's variable-load factor; variable ones take ψ2 = 0.3 in the
 * seismic case. A horizontal force is taken towards the face being checked (adverse).
 */
export function loadsOf(p, ref, xmin, xmax, warnings = null) {
  const list = Array.isArray(p.loads) ? p.loads : [];
  const clampX = (x) => Math.max(xmin, Math.min(xmax, x));
  if (warnings) list.forEach((L, i) => {
    const a = ref + num(L.at, 0), b = L.kind === "line" ? a : a + Math.max(0, num(L.width, 1));
    if (a < xmin - 1e-6 || b > xmax + 1e-6) warnings.push(`Load ${i + 1} reaches past the end of the model: Talus moved it to the edge. Check where it is measured from.`);
    if (L.kind !== "line" && !(num(L.width, 1) > 0)) warnings.push(`Load ${i + 1} has no width, so it carries nothing. Use a line load for a wall or footing edge.`);
  });
  return (psi = 1, face = null) => {
    const strips = [], lines = [];
    const dir = face ? Math.sign(face.toe[0] - face.crest[0]) || 1 : 1;
    for (const L of list) {
      const k = L.permanent ? 1 : psi;
      const x = clampX(ref + num(L.at, 0));
      if (L.kind === "line") {
        const V = num(L.V, 0), Hh = num(L.H, 0);
        if (V || Hh) lines.push({ x, fx: Hh * k * dir, fy: -V * k, variable: !L.permanent, V: V * k, H: Hh * k });
      } else {
        // a trapezoid: q at the near edge, q2 at the far edge (blank: the same as q)
        const q = num(L.q, 0), q2 = num(L.q2, q), x2 = clampX(ref + num(L.at, 0) + Math.max(0, num(L.width, 1)));
        if ((q || q2) && x2 > x) strips.push({ x1: x, x2, q: q * k, ...(q2 !== q ? { q2: q2 * k } : {}), variable: !L.permanent });
      }
    }
    return { strips, lines };
  };
}

// ---------------------------------------------------------------- cut slope

function cutCases(p) {
  const face = faceOf(p);
  const H = face.H, cot = face.overallCot;
  const D = Math.max(1, num(p.geom.base, H));
  const front = Math.max(2 * H, 10), back = Math.max(3 * H, 15);
  const xt = front, xc = front + face.run, xr = xc + back;
  const ground = [[0, 0], ...face.pts.map(([x, y]) => [xt + x, y]), [xr, H]];
  const soil = soilFrom(p.soil);
  const lowerSoil = p.lower?.on ? soilFrom(p.lower) : null;
  const yLower = H - num(p.lower?.depth, 5);
  const layers = (undrained) => {
    const L = [{ top: null, mat: asMaterial(soil, undrained) }];
    if (lowerSoil) L.push({ top: flat(yLower, 0, xr), mat: asMaterial(lowerSoil, undrained) });
    return L;
  };
  // groundwater: at a depth below toe level in front, rising under the face to a
  // depth below the crest at the crest edge, and level behind it (never above ground)
  let piezo = null, flow = null;
  if (p.water?.on) {
    const yf = -num(p.water.front, 0), yb = Math.max(yf, H - num(p.water.back, H / 2));
    if (p.water.flow) {
      // finite element flow net between the water level in front and the one far behind
      const net = cachedFlow({ ground, bottom: -Math.max(1, num(p.geom.base, H)), layers: layers(false) }, { left: yf, right: yb });
      flow = net.flow; piezo = net.piezo;
    } else {
      const line = [[0, yf], [xt, yf], [xc, yb], [xr, yb]];
      piezo = lower(line, ground, 0, xr);
    }
  }
  const q = num(p.load?.q, 0);
  const strip = (psi = 1) => q > 0 ? [{ x1: xc + num(p.load.setback, 1), x2: Math.min(xr, xc + num(p.load.setback, 1) + num(p.load.width, 10)), q: q * psi, variable: true }] : [];
  const warnings = [];
  commonChecks(p, H, warnings);
  if (lowerSoil && yLower <= -D) warnings.push(`The lower layer starts ${num(p.lower.depth, 5)} m below the crest, below the firm stratum (${+(H + D).toFixed(2)} m down), so it has no effect.`);
  if (q > 0 && num(p.load.setback, 1) >= back) warnings.push("The surcharge starts beyond the end of the model, so it carries nothing.");
  const extra = loadsOf(p, xc, 0, xr, warnings), cutFace = { toe: [xt, 0], crest: [xc, H] };
  const loads = (psi = 1, f = cutFace) => { const e = extra(psi, f); return { strips: [...strip(psi), ...e.strips], lines: e.lines }; };
  // soil nails / anchors: rows spread evenly up the face, each pointing into the slope
  const reinforcement = [];
  if (p.nails?.on) {
    const rows = Math.max(1, Math.min(20, Math.round(num(p.nails.rows, 4))));
    for (let i = 0; i < rows; i++) {
      const y = H * (i + 0.5) / rows;
      reinforcement.push({ x: xt + faceX(face, y), y, angle: num(p.nails.angle, 15), length: num(p.nails.length, 8),
        T: num(p.nails.T, 60), qb: num(p.nails.qb, 40), dir: 1,
        ...(p.nails.type === "anchor" ? { kind: "anchor", bond: Math.min(num(p.nails.length, 8), Math.max(0.5, num(p.nails.bond, 4))) } : { kind: "nail" }) });
    }
  }
  reinforcement.push(...pileRow(p, xt + num(p.piles?.x, 0), ground));
  pileCheck(p, xt + num(p.piles?.x, 0), 0, xr, warnings);
  const base = { ground, bottom: -D, face: { toe: [xt, 0], crest: [xc, H] }, gw: 9.81, factors: factorsOf(p), crack: crackOf(p), reinforcement, flow };
  const T = targetsOf(p);
  const clayey = soil.clay || lowerSoil?.clay;
  const cases = [
    { key: "long", name: "Long term (drained)", target: T.static, model: { ...base, layers: layers(false), piezo, ...loads() },
      note: `Effective strength c', φ' with ${flow ? `pore pressures from the flow net (seepage ${flowText(flow)})` : "the groundwater line"}; surcharge on the crest.` },
  ];
  if (clayey) cases.push({ key: "short", name: "Short term (undrained)", target: T.short,
    model: { ...base, layers: layers(true), piezo, ...loads() },
    note: "Right after excavation: clays at their undrained strength su (total stress)." });
  const eq = seismicCoefficients(p, H, Math.atan(1 / cot) * 180 / Math.PI);
  if (eq) cases.push({ key: "seismic", name: "Seismic (pseudo-static)", target: T.seismic, seismic: eq,
    model: { ...base, layers: layers(true), piezo, ...loads(0.3), seismic: { kh: eq.kh, kv: eq.kv }, factors: seismicFactors(p) },
    note: "Earthquake as a steady push kh·W towards the face and ±kv·W vertically; clays undrained; 30% of the surcharge (ψ2)." });
  return { cases, geometry: { ground, H, xt, xc, xr, bottom: -D, layers: layers(false), piezo, flow, lowerY: lowerSoil ? yLower : null, reinforcement, faceDir: -1, benches: face.benches }, extras: {}, warnings };
}

// ---------------------------------------------------------------- embankment

function embankmentCases(p) {
  const face = faceOf(p);
  const H = face.H, cot = face.overallCot, B = Math.max(1, num(p.geom.crest, 8));
  const D = Math.max(1, num(p.geom.base, H));
  const front = Math.max(2.5 * H, 12);
  const x1 = front, x2 = x1 + face.run, x3 = x2 + B, x4 = x3 + face.run, xr = x4 + front;
  // the same benched face on both sides
  const left = face.pts.map(([x, y]) => [x1 + x, y]), right = face.pts.slice().reverse().map(([x, y]) => [x4 - x, y]);
  const ground = [[0, 0], ...left, ...right, [xr, 0]];
  const fill = soilFrom(p.fill), found = soilFrom(p.soil);
  const layers = (undrainedFound, undrainedFill = false) => [
    { top: null, mat: asMaterial(fill, undrainedFill) },
    { top: flat(0, 0, xr), mat: asMaterial(found, undrainedFound) },
  ];
  const hw = p.water?.on ? Math.min(H - 0.1, Math.max(0, num(p.water.level, 0))) : 0;
  const lowW = p.water?.on ? Math.min(hw, Math.max(0, num(p.water.low, 0))) : 0;
  const warnings = [];
  commonChecks(p, H, warnings);
  if (p.water?.on && num(p.water.level, 0) > H - 0.1) warnings.push(`The water level (${p.water.level} m) is at or above the crest (${+H.toFixed(2)} m): it would overtop, so Talus held it 0.1 m below the crest.`);
  if (p.water?.on && num(p.water.low, 0) > num(p.water.level, 0)) warnings.push("The drawdown level is above the full water level: Talus used the full level, so the drawdown case changes nothing.");
  if (p.water?.on && !(num(p.water.level, 0) > 0)) warnings.push("Water is on but its level is 0 m, so no water is held against the embankment.");
  // steady seepage: from the water face at hw straight to the land-side toe
  const xw = x1 + faceX(face, hw);
  let seep = hw > 0
    ? upper(lower([[0, hw], [xw, hw], [x4, 0], [xr, 0]], ground, 0, xr), [[0, hw], [xw, hw], [xw + 1e-6, -1e3], [xr, -1e3]], 0, xr)
    : flat(0, 0, xr);
  // after a rapid drawdown the water inside stays put; outside it falls to lowW
  let drawn = hw > 0
    ? upper(lower([[0, hw], [xw, hw], [x4, 0], [xr, 0]], ground, 0, xr), flat(lowW, 0, xr), 0, xr)
    : null;
  // or by finite elements: water at hw on the left, at original ground on the right
  let flow = null;
  if (hw > 0 && p.water?.flow) {
    const net = cachedFlow({ ground, bottom: -D, layers: layers(false) }, { left: hw, right: 0 });
    flow = net.flow; seep = net.piezo;
    drawn = upper(lower(net.piezo, ground, 0, xr), flat(lowW, 0, xr), 0, xr);
  }
  const q = num(p.load?.q, 0);
  const strip = (psi = 1) => q > 0 ? [{ x1: x2 + num(p.load.setback, 0.5), x2: Math.min(x3, x2 + num(p.load.setback, 0.5) + num(p.load.width, B)), q: q * psi, variable: true }] : [];
  const land = { toe: [x4, 0], crest: [x3, H] }, waterFace = { toe: [x1, 0], crest: [x2, H] };
  if (q > 0 && num(p.load.setback, 0.5) + num(p.load.width, B) > B + 1e-6) warnings.push(`The surcharge runs past the crest (${+B.toFixed(2)} m wide): Talus kept it on the crest.`);
  const extra = loadsOf(p, x2, 0, xr, warnings);
  const loads = (psi = 1, f = land) => { const e = extra(psi, f); return { strips: [...strip(psi), ...e.strips], lines: e.lines }; };
  // geogrids across the fill, face to face, from near the base up
  const reinforcement = [];
  if (p.grids?.on) {
    const n = Math.max(1, Math.min(40, Math.round(num(p.grids.n, 1))));
    for (let i = 0; i < n; i++) {
      const y = num(p.grids.bottom, 0.25) + i * Math.max(0.1, num(p.grids.spacing, 0.5));
      if (y >= H - 0.05) { warnings.push(`Only ${i} of the ${n} geogrid layers fit below the crest at this spacing; the rest are left out.`); break; }
      reinforcement.push({ kind: "grid", y, x0: x1 + faceX(face, y), x1: x4 - faceX(face, y), x: x1 + faceX(face, y),
        T: Math.max(0, num(p.grids.T, 200)), Ci: Math.max(0, num(p.grids.Ci, 0.8)) });
    }
  }
  const landPiles = pileRow(p, x4 - num(p.piles?.x, 0), ground), waterPiles = pileRow(p, x1 + num(p.piles?.x, 0), ground);
  pileCheck(p, x4 - num(p.piles?.x, 0), 0, xr, warnings);
  const base = { ground, bottom: -D, gw: 9.81, factors: factorsOf(p), crack: crackOf(p) };
  const wet = { ...base, flow };
  const staged = p.water?.staged === true;       // the steady seepage and drawdown cases use the flow net
  const T = targetsOf(p);
  const cases = [];
  // built in stages on soft ground: each lift is checked undrained, the foundation having
  // gained su = ratio × U × (fill load of the earlier lifts) by consolidation (Ladd 1991)
  const st = p.stages;
  const lifts = st?.on && found.clay ? (st.rows || []).map((r) => ({ h: num(r.h, 0), U: Math.min(1, Math.max(0, num(r.U, 0) / 100)) })).filter((r) => r.h > 0 && r.h < H - 0.05).sort((a, b) => a.h - b.h) : [];
  if (st?.on && !found.clay) warnings.push("Staged construction needs a clay foundation with an undrained strength: it is left out.");
  else if (st?.on && !lifts.length) warnings.push("Staged construction is on but no stage is below the full height: add stage heights below the crest.");
  if (lifts.length) {
    const ratio = num(st.ratio, 0.22), xs = [];
    for (let i = 0; i <= 200; i++) xs.push(xr * i / 200);
    for (const [x] of ground) xs.push(x);
    xs.sort((a, b) => a - b);
    const gain = (h, U) => xs.map((x) => [x, ratio * U * fill.gamma * Math.max(0, Math.min(yAt(ground, x), h))]);
    const stages = [...lifts, { h: H, U: null }];
    stages.forEach((s, k) => {
      const prev = k ? stages[k - 1] : null, last = k === stages.length - 1;
      const g = last ? ground : lower(ground, flat(s.h, 0, xr), 0, xr);
      const foundMat = { ...asMaterial(found, true), ...(prev ? { gain: gain(prev.h, prev.U) } : {}) };
      const lay = [{ top: null, mat: asMaterial(fill, fill.clay) }, { top: flat(0, 0, xr), mat: foundMat }];
      const crestX = x4 - faceX(face, s.h);
      cases.push({ key: last ? "eoc" : `stage${k + 1}`, name: last ? `End of construction (stage ${k + 1})` : `Stage ${k + 1}: fill to ${s.h} m`, target: T.short,
        model: { ...base, ground: g, face: { toe: [x4, 0], crest: [crestX, s.h] }, reinforcement: [...reinforcement.filter((r) => r.y === undefined || r.y < s.h), ...landPiles], layers: lay, piezo: flat(0, 0, xr), ...(last ? loads() : { strips: [], lines: [] }) },
        note: prev ? `Fill raised to ${s.h} m after ${Math.round(prev.U * 100)}% consolidation under ${prev.h} m: the foundation's su has gained ${ratio} × ${Math.round(prev.U * 100)}% × the fill load of the ${prev.h} m stage (up to ${(ratio * prev.U * fill.gamma * prev.h).toFixed(1)} kPa under the full fill).` : `First stage to ${s.h} m on the foundation's own su.` });
    });
  }
  if (!lifts.length && (found.clay || fill.clay)) cases.push({ key: "eoc", name: "End of construction", target: T.short,
    model: { ...base, face: land, reinforcement: [...reinforcement, ...landPiles], layers: layers(true, fill.clay), piezo: flat(0, 0, xr), ...loads() },
    note: "Just built: clays at undrained strength su, groundwater at original ground." });
  // end of construction in effective stress, with the pore pressures the fill load sets up
  const cons = p.construction;
  if (cons?.on && (num(cons.Bfill, 0) > 0 || num(cons.Bfound, 0) > 0)) cases.push({ key: "eocB", name: "End of construction (B̄)", target: T.short,
    model: { ...base, face: land, reinforcement: [...reinforcement, ...landPiles], layers: layers(false), piezo: flat(0, 0, xr), ...loads(),
      bbar: { fill: Math.min(1, Math.max(0, num(cons.Bfill, 0))), found: Math.min(1, Math.max(0, num(cons.Bfound, 0))), gamma: fill.gamma, base: 0 } },
    note: `Effective strengths c', φ' with construction pore pressures: B̄ ${num(cons.Bfill, 0)} times the fill above each point in the fill, B̄ ${num(cons.Bfound, 0)} times the fill load in the foundation (Skempton 1954), plus groundwater at original ground.` });
  cases.push({ key: "long", name: hw > 0 ? "Long term, steady seepage" : "Long term (drained)", target: T.static,
    model: { ...wet, face: land, reinforcement: [...reinforcement, ...landPiles], layers: layers(false), piezo: seep, ...loads() },
    note: hw > 0 ? (flow ? `Water held on the left at full level; pore pressures from the flow net (seepage ${flowText(flow)}); land-side slope.` : "Water held on the left at full level; seepage line straight to the right toe; land-side slope.") : "Effective strength c', φ'." });
  if (hw > 0) cases.push({ key: "drawdown", name: "Rapid drawdown", target: T.transient,
    model: { ...wet, flowCap: !!flow, face: waterFace, reinforcement: [...reinforcement, ...waterPiles], layers: layers(false), piezo: drawn, ...loads(1, waterFace) },
    ...(staged ? { staged: { before: { ...wet, face: waterFace, reinforcement: [...reinforcement, ...waterPiles], layers: layers(false), piezo: seep, ...loads(1, waterFace) } } } : {}),
    note: staged
      ? `Water outside drops from ${hw.toFixed(1)} m to ${lowW.toFixed(1)} m. Three-stage method (Duncan, Wright and Wong 1990; USACE EM 1110-2-1902 App. G): consolidation stresses from full-water steady seepage, undrained strengths in the soils that do not drain freely (k below 1e-5 m/s) from the R envelope, drained where that is lower.`
      : `Water outside drops from ${hw.toFixed(1)} m to ${lowW.toFixed(1)} m faster than the fill drains (pore pressures stay at the steady-state ${flow ? "flow net" : "line"}); water-side slope.` });
  const eq = seismicCoefficients(p, H, Math.atan(1 / cot) * 180 / Math.PI);
  if (eq) cases.push({ key: "seismic", name: "Seismic (pseudo-static)", target: T.seismic, seismic: eq,
    model: { ...wet, face: land, reinforcement: [...reinforcement, ...landPiles], layers: layers(true, fill.clay), piezo: seep, ...loads(0.3), seismic: { kh: eq.kh, kv: eq.kv }, factors: seismicFactors(p) },
    note: "Earthquake as kh·W towards the land-side face and ±kv·W; clays undrained; 30% of the surcharge (ψ2)." });
  return { cases, geometry: { ground, H, xr, bottom: -D, layers: layers(false), piezo: seep, flow, x1, x2, x3, x4, faceDir: 1, benches: face.benches, reinforcement: [...reinforcement, ...landPiles] }, extras: {}, warnings };
}

// ---------------------------------------------------------------- revetment

/** Armour design for a revetment project (used by the cases and shown on its own). */
export function armourDesign(p) {
  const g = p.geom, w = p.waves, a = p.armour;
  const cot = Math.max(1, num(g.cot, 2));
  const Tp = Math.max(1, num(w.Tp, 8));
  const HWL = num(p.water.HWL, 1.5), LWL = num(p.water.LWL, 0);
  const h = Math.max(0.5, HWL - num(g.toe, -3));
  // the design wave at the toe: as given, or from deep water by shoaling and breaking (Goda 2000)
  let Hs = Math.max(0.1, num(w.Hs, 2)), transform = null;
  if (w.given === "deep") {
    transform = { H0: Hs, ...godaHs(Hs, Tp / 1.05, h, num(w.seabed, 0.01)) };
    Hs = Math.max(0.1, transform.Hs);
  }
  const Tm = Tp / 1.2;
  const N = Math.min(7500, Math.max(500, Math.round(num(w.hours, 6) * 3600 / Tm)));
  const common = { Hs, Tp, h, cot, rhoW: num(a.rhoW, 1025) };
  let unit;
  if (a.type === "accropode1" || a.type === "accropode2") {
    unit = accropode({ ...common, rhoC: num(a.rhoC, 2400), unit: a.type, section: w.section || "trunk", seabedSlope: num(w.seabed, 0.01) });
  } else if (COEFFS[a.type] && a.type !== "rock") {
    unit = concreteUnit({ ...common, rhoC: num(a.rhoC, 2400), unit: a.type, section: w.section || "trunk", N, Nod: a.Nod ? num(a.Nod, 0.5) : 0.5, breaking: Hs / h > 0.6, governing: a.governing || "max" });
  } else {
    unit = rockArmour({ ...common, rhoR: num(a.rhoR, 2650), P: num(a.P, 0.4), S: a.S ? num(a.S, 2) : damageLevels(cot).start, N, breaking: Hs / h > 0.6, governing: a.governing || "max" });
  }
  const ht = Math.max(0.1, num(a.toeRatio, 0.8) * h);
  const toeRock = toe({ Hs, h, ht, rhoR: num(a.rhoR, 2650), rhoW: num(a.rhoW, 1025) });
  const gammaF = unit.kind === "rock" ? (num(a.P, 0.4) <= 0.15 ? 0.55 : 0.4) : COEFFS[unit.kind].gammaF;
  const ru = runup({ Hs, Tp, cot, gammaF });
  const ot = overtopping({ Hs, Rc: num(g.crest, 4) - HWL, gammaF });
  return { unit, toe: toeRock, runup: ru, overtopping: ot, h, N, HWL, LWL, Hs, transform };
}

function revetmentCases(p) {
  const g = p.geom;
  let Zc = num(g.crest, 4);
  const Zt = num(g.toe, -3), cot = Math.max(1, num(g.cot, 2));
  const warnings = [];
  if (Zc < Zt + 0.5) { warnings.push(`The crest (${Zc} m) must be above the seabed at the toe (${Zt} m): Talus drew it 0.5 m above the toe. Check the levels.`); Zc = Zt + 0.5; }
  const H = Zc - Zt;
  const D = Math.max(1, num(g.base, 6));
  const design = armourDesign(p);
  const ta = design.unit.thickness, tu = design.unit.underlayer.thickness;
  const front = Math.max(2.5 * H, 15);
  const xt = front, xc = xt + H * cot, xr = xc + Math.max(num(g.berm, 10) + 2 * H, 2.5 * H);
  const ground = [[0, Zt], [xt, Zt], [xc, Zc], [xr, Zc]];
  const sec = Math.sqrt(1 + cot * cot) / cot;           // vertical thickness per normal thickness on the face
  const face = (t) => [[xt - 1e3, Zt - t * sec - 1e3 / cot], [xc + 1e3, Zc - t * sec + 1e3 / cot]];
  const topU = lower(ground, upper(face(ta), flat(Zt, 0, xr), 0, xr), 0, xr);
  const topC = lower(ground, upper(face(ta + tu), flat(Zt, 0, xr), 0, xr), 0, xr);
  const armourMat = design.unit.kind === "rock" ? PRESETS.armourRock : PRESETS.concreteUnits;
  const core = soilFrom(p.core), found = soilFrom(p.soil);
  const layers = (undrained) => [
    { top: null, mat: asMaterial(armourMat, false) },
    { top: topU, mat: asMaterial(PRESETS.underlayer, false) },
    { top: topC, mat: asMaterial(core, undrained) },
    { top: flat(Zt, 0, xr), mat: asMaterial(found, undrained) },
  ];
  const gw = num(p.water.gw, 10.05);
  const HWL = num(p.water.HWL, 1.5), LWL = num(p.water.LWL, 0);
  commonChecks(p, H, warnings);
  if (LWL > HWL) warnings.push(`Low water (${LWL} m) is above high water (${HWL} m). Check the two levels.`);
  if (HWL > Zc) warnings.push(`High water (${HWL} m) is above the crest (${Zc} m): the crest is under water and overtopping is green water.`);
  if (HWL <= Zt) warnings.push(`High water (${HWL} m) is at or below the seabed at the toe (${Zt} m): there are no waves at the structure to design the armour for.`);
  if (p.water.inside !== undefined && p.water.inside !== null && p.water.inside !== "" && (num(p.water.inside, 0) > Zc || num(p.water.inside, 0) < Zt)) warnings.push("The water inside during drawdown is outside the structure (above the crest or below the toe).");
  const Hs = design.Hs;
  const still = (z) => flat(z, 0, xr);
  // inside at zi, outside at zo (zo < zi): outside water to the face, the face itself, then zi inland
  const lag = (zi, zo) => upper(flat(zo, 0, xr), lower(still(zi), ground, 0, xr), 0, xr);
  const q = num(p.load?.q, 0);
  const strip = (psi = 1) => q > 0 ? [{ x1: xc + num(p.load.setback, 2), x2: Math.min(xr, xc + num(p.load.setback, 2) + num(p.load.width, 8)), q: q * psi, variable: true }] : [];
  const extra = loadsOf(p, xc, 0, xr, warnings), revFace = { toe: [xt, Zt], crest: [xc, Zc] };
  const loads = (psi = 1, f = revFace) => { const e = extra(psi, f); return { strips: [...strip(psi), ...e.strips], lines: e.lines }; };
  // geogrids in the backfill, from the core behind the armour inland; a pile row from the toe
  const reinforcement = [];
  if (p.grids?.on) {
    const n = Math.max(1, Math.min(40, Math.round(num(p.grids.n, 1))));
    const skin = (ta + tu) * sec * cot;
    for (let i = 0; i < n; i++) {
      const y = Zt + num(p.grids.bottom, 0.5) + i * Math.max(0.1, num(p.grids.spacing, 0.6));
      if (y >= Zc - 0.05) { warnings.push(`Only ${i} of the ${n} geogrid layers fit below the crest at this spacing; the rest are left out.`); break; }
      const x0 = xt + (y - Zt) * cot + skin;
      reinforcement.push({ kind: "grid", y, x0, x1: Math.min(xr, x0 + Math.max(0.5, num(p.grids.length, 8))), x: x0,
        T: Math.max(0, num(p.grids.T, 60)), Ci: Math.max(0, num(p.grids.Ci, 0.8)) });
    }
  }
  reinforcement.push(...pileRow(p, xt + num(p.piles?.x, 0), ground));
  pileCheck(p, xt + num(p.piles?.x, 0), 0, xr, warnings);
  const base = { ground, bottom: Zt - D, gw, face: { toe: [xt, Zt], crest: [xc, Zc] }, factors: factorsOf(p), crack: { depth: 0, water: 0 }, reinforcement };
  const T = targetsOf(p);
  const trough = Math.max(Zt + 0.01, LWL - 0.5 * Hs);
  // How far the water inside lags behind a falling sea depends on how freely the core drains.
  const LAG = { rockfill: 0, denseSand: 0.25, sand: 0.5, looseSand: 0.5, fill: 0.5, weakRock: 0.5 };
  const lagFrac = p.water.inside !== undefined && p.water.inside !== null && p.water.inside !== ""
    ? null : (LAG[core.preset] ?? 1);
  const inside = lagFrac === null ? num(p.water.inside, HWL) : LWL + lagFrac * (HWL - LWL);
  // Hydraulic stability of the armour itself is the armour check; the global cases
  // look at surfaces that go through the armour and underlayer into the core.
  const minDepth = 1.05 * (ta + tu) * sec;
  const cases = [
    { key: "high", name: "High water, steady", target: T.static, minDepth, model: { ...base, layers: layers(false), piezo: still(HWL), ...loads() },
      note: `Water at HWL ${HWL.toFixed(2)} m inside and out.` },
    { key: "low", name: "Low water, steady", target: T.static, minDepth, model: { ...base, layers: layers(false), piezo: still(LWL), ...loads() },
      note: `Water at LWL ${LWL.toFixed(2)} m inside and out.` },
    { key: "drawdown", name: "Drawdown under wave trough", target: T.transient, minDepth, model: { ...base, layers: layers(false), piezo: lag(Math.max(inside, trough), trough), ...loads() },
      note: `Sea at LWL − Hs/2 = ${trough.toFixed(2)} m (low tide plus wave run-down) while the water inside the ${core.name.toLowerCase()} lags at ${Math.max(inside, trough).toFixed(2)} m${lagFrac === null ? " (as entered)" : lagFrac === 1 ? " (does not drain: stays at HWL)" : ""}.` },
  ];
  const eq = seismicCoefficients(p, H, Math.atan(1 / cot) * 180 / Math.PI);
  const mid = (HWL + LWL) / 2;
  if (eq) cases.push({ key: "seismic", name: "Seismic (pseudo-static)", target: T.seismic, minDepth, seismic: eq,
    model: { ...base, layers: layers(true), piezo: still(mid), ...loads(0.3), seismic: { kh: eq.kh, kv: eq.kv }, factors: seismicFactors(p) },
    note: `Earthquake at mean water ${mid.toFixed(2)} m; kh·W towards the sea, ±kv·W; clays undrained; 30% of the surcharge.` });
  return {
    cases,
    geometry: { ground, H, xt, xc, xr, bottom: Zt - D, layers: layers(false), piezo: still(HWL), topU, topC, Zt, Zc, ta, tu, water: { HWL, LWL }, faceDir: -1, reinforcement,
      armour: { kind: design.unit.kind === "rock" ? "rock" : "unit", Dn: design.unit.DnDesign, thickness: ta, toe: [xt, Zt], crest: [xc, Zc] } },
    extras: { armour: design },
    warnings,
  };
}

// ---------------------------------------------------------------- any section

/** Points typed or pasted as "x, y" lines (commas, tabs or spaces), sorted by x. */
/** The seepage through a section, in words. */
export function flowText(flow) {
  const q = flow.q * 86400;                 // m3/day per m run
  return q >= 0.1 ? `${q.toFixed(2)} m³/day per m` : `${(q * 1000).toFixed(q * 1000 >= 1 ? 1 : 3)} L/day per m`;
}

export function parsePoints(text) {
  if (Array.isArray(text)) return text.filter((p) => Number.isFinite(+p[0]) && Number.isFinite(+p[1])).map((p) => [+p[0], +p[1]]).sort((a, b) => a[0] - b[0]);
  const pts = [];
  for (const line of String(text || "").split(/[\r\n;]+/)) {
    const nums = line.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) pts.push([nums[0], nums[1]]);
  }
  return pts.sort((a, b) => a[0] - b[0]);
}

/** Crest and toe of the face: the highest and lowest ground with the slope between them. */
function faceOfGround(ground) {
  let hi = 0, lo = 0;
  ground.forEach((p, i) => { if (p[1] > ground[hi][1] + 1e-9) hi = i; if (p[1] < ground[lo][1] - 1e-9) lo = i; });
  if (ground[hi][0] < ground[lo][0]) {
    // falls to the right: crest is the last high point before the fall, toe the first low point after it
    let c = hi; while (c + 1 < lo && ground[c + 1][1] >= ground[hi][1] - 1e-6) c++;
    let t = lo; while (t - 1 > c && ground[t - 1][1] <= ground[lo][1] + 1e-6) t--;
    return { crest: ground[c], toe: ground[t] };
  }
  let c = hi; while (c - 1 > lo && ground[c - 1][1] >= ground[hi][1] - 1e-6) c--;
  let t = lo; while (t + 1 < c && ground[t + 1][1] <= ground[lo][1] + 1e-6) t++;
  return { crest: ground[c], toe: ground[t] };
}

function sectionCases(p) {
  const warnings = [];
  let ground = parsePoints(p.ground);
  if (ground.length < 2) { ground = parsePoints(DEFAULTS.section.ground); warnings.push("The ground needs at least two x, y points: the example section is shown until it has them."); }
  for (let i = 1; i < ground.length; i++) if (ground[i][0] === ground[i - 1][0]) { warnings.push(`Two ground points share x = ${ground[i][0]}: a vertical step. Move one by a few millimetres so the face has a slope.`); break; }
  const x0 = ground[0][0], x1 = ground[ground.length - 1][0];
  const yMin = Math.min(...ground.map((q) => q[1]));
  const bottom = Math.min(num(p.base, yMin - 10), yMin - 0.5);
  if (num(p.base, -Infinity) > yMin - 0.5) warnings.push(`The hard base (${p.base} m) is not below the lowest ground (${yMin} m): Talus put it at ${+(yMin - 0.5).toFixed(2)} m.`);
  const span = (line) => {
    const pts = parsePoints(line);
    if (!pts.length) return null;
    return [[x0, pts[0][1]], ...pts.filter((q) => q[0] > x0 && q[0] < x1), [x1, pts[pts.length - 1][1]]];
  };
  const specs = (p.layers?.length ? p.layers : DEFAULTS.section.layers).map((L, i) => ({ soil: soilFrom(L.soil), top: i === 0 ? null : span(L.top) }))
    .filter((L, i) => i === 0 || L.top);
  const dropped = (p.layers || []).filter((L, i) => i > 0 && !parsePoints(L.top).length).length;
  if (dropped) warnings.push(`${dropped} layer${dropped > 1 ? "s have" : " has"} no top points and ${dropped > 1 ? "are" : "is"} left out.`);
  const layers = (undrained) => specs.map((L) => ({ top: L.top, mat: asMaterial(L.soil, undrained) }));
  const mode = p.water?.mode || "none";
  const line = mode === "line" ? span(p.water.line) : null;
  if (mode === "line" && !line) warnings.push("Pore water is set to a water line but the line has no points, so the section is dry.");
  let piezo = line ? line : null, flow = null;
  const ru = mode === "ru" ? Math.max(0, Math.min(1, num(p.water.ru, 0))) : 0;
  if (mode === "flow") {
    // finite element flow net between water levels at the two ends of the section
    const lv = (v) => (v === undefined || v === null || v === "" || !Number.isFinite(+v) ? null : +v);
    const left = lv(p.water.left), right = lv(p.water.right);
    if (left !== null || right !== null) {
      const net = cachedFlow({ ground, bottom, layers: layers(false) }, { left, right });
      flow = net.flow; piezo = net.piezo;
    } else warnings.push("The flow net needs a water level at one end at least: the section is dry until one is given.");
  }
  const face = faceOfGround(ground);
  const H = Math.max(0.1, face.crest[1] - face.toe[1]);
  if (face.crest[1] - face.toe[1] < 0.1) warnings.push("The ground is level: there is no slope to fail. Give the ground points a crest and a toe.");
  const slopeDeg = Math.atan(H / Math.max(0.01, Math.abs(face.toe[0] - face.crest[0]))) * 180 / Math.PI;
  const q = num(p.load?.q, 0);
  const a = num(p.load?.x1, x0), b = num(p.load?.x2, x0);
  const strip = (psi = 1) => (q > 0 && Math.abs(b - a) > 0 ? [{ x1: Math.min(a, b), x2: Math.max(a, b), q: q * psi, variable: true }] : []);
  if (q > 0 && !(Math.abs(b - a) > 0)) warnings.push("The surcharge has the same From x and To x, so it carries nothing.");
  const extra = loadsOf(p, 0, x0, x1, warnings);
  const loads = (psi = 1, f = face) => { const e = extra(psi, f); return { strips: [...strip(psi), ...e.strips], lines: e.lines }; };
  const reinforcement = pileRow(p, num(p.piles?.x, (face.crest[0] + face.toe[0]) / 2), ground);
  pileCheck(p, num(p.piles?.x, (face.crest[0] + face.toe[0]) / 2), x0, x1, warnings);
  commonChecks(p, H, warnings);
  const base = { ground, bottom, face, gw: 9.81, factors: factorsOf(p), crack: crackOf(p), ru, reinforcement, flow };
  const T = targetsOf(p);
  const clayey = specs.some((L) => L.soil.clay && (L.soil.su > 0 || L.soil.suRatio > 0));
  const water = flow ? `pore pressures from the flow net (seepage ${flowText(flow)})` : piezo ? "the water line" : ru ? `ru = ${ru}` : "no water";
  const cases = [{ key: "long", name: "Long term (drained)", target: T.static, model: { ...base, layers: layers(false), piezo, ...loads() },
    note: `Effective strength c', φ' with ${water}.` }];
  if (clayey) cases.push({ key: "short", name: "Short term (undrained)", target: T.short, model: { ...base, layers: layers(true), piezo, ...loads() },
    note: "Layers with an undrained strength at su (with its increase with depth and cap); the others drained." });
  const eq = seismicCoefficients(p, H, slopeDeg);
  if (eq) cases.push({ key: "seismic", name: "Seismic (pseudo-static)", target: T.seismic, seismic: eq,
    model: { ...base, layers: layers(true), piezo, ...loads(0.3), seismic: { kh: eq.kh, kv: eq.kv }, factors: seismicFactors(p) },
    note: "kh·W towards the face and ±kv·W; layers with su undrained; 30% of the surcharge (ψ2)." });
  const faceDir = face.crest[0] < face.toe[0] ? 1 : -1;
  return { cases, geometry: { ground, H, xr: x1, bottom, layers: layers(false), piezo, flow, faceDir, reinforcement }, extras: {}, warnings };
}

/** Every load case of a project: [{ key, name, target, model, note, seismic? }] plus the geometry to draw. */
export function buildCases(project) {
  const p = complete(project);
  const out = { project: p, ...(p.type === "embankment" ? embankmentCases(p) : p.type === "revetment" ? revetmentCases(p) : p.type === "section" ? sectionCases(p) : cutCases(p)) };
  // reinforcement counted as a resistance (divided by F) rather than as a load
  if (p.advanced?.reinf === "passive") for (const c of out.cases) if (c.model) c.model.passive = true;
  if (p.wedge?.on && (p.type === "cut" || p.type === "section")) {
    const w = wedgeOf(p, out);
    out.extras = { ...(out.extras || {}), wedge: w };
    for (const [n, r] of [["static", w.static], ["in the earthquake", w.seismic]]) {
      if (r && r.F !== null && r.F < r.target) out.warnings = [...(out.warnings || []), `Rock wedge ${n}: F = ${r.F.toFixed(2)}, below the ${r.target} needed (see the Rock wedge tab).`];
    }
    if (w.static.F === null && w.static.reason && !w.static.W) out.warnings = [...(out.warnings || []), `Rock wedge: ${w.static.reason}`];
  }
  return out;
}

/**
 * A rock wedge on two joint sets behind the face (wedge.js), statically and in the
 * earthquake (kh of the seismic case, along the line of intersection). Strength takes
 * the design basis's partial factors; the target is the static or seismic one.
 */
export function wedgeOf(p, built) {
  const w = p.wedge, f = factorsOf(p), t = targetsOf(p);
  const H = num(w.H, p.type === "cut" ? num(p.geom.H, 10) : 10);
  const faceDip = num(w.faceDip, p.type === "cut" ? Math.atan(1 / Math.max(0.01, num(p.geom.cot, 1))) / Math.PI * 180 : 60);
  const dirF = num(w.faceDir, 180);
  const joint = (j) => ({ dip: num(j?.dip, 45), dir: num(j?.dir, dirF), c: num(j?.c, 0) / f.c, phi: Math.atan(Math.tan(num(j?.phi, 30) * Math.PI / 180) / f.tanphi) * 180 / Math.PI });
  const input = {
    j1: joint(w.j1), j2: joint(w.j2), face: { dip: faceDip, dir: dirF }, top: { dip: num(w.topDip, 0), dir: num(w.topDir, dirF) },
    H, gamma: num(w.gamma, 26), water: Math.max(0, Math.min(1, num(w.water, 0) / 100)),
    bolt: num(w.T, 0) > 0 ? { T: num(w.T, 0), plunge: num(w.plunge, 15), trend: num(w.trend, (dirF + 180) % 360) } : null,
    passive: p.advanced?.reinf === "passive",
  };
  const eq = built.cases.find((c) => c.key === "seismic")?.model?.seismic;
  const stat = wedge(input);
  const quake = eq?.kh > 0 ? wedge({ ...input, kh: eq.kh }) : null;
  return { input, static: { ...stat, target: t.static }, seismic: quake ? { ...quake, target: t.seismic, kh: eq.kh } : null };
}

export { yAt };
