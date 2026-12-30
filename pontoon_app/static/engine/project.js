// A project is the handful of numbers the page asks for. Everything else is
// derived here from AS 3962 so the defaults are a code-compliant starting point:
// pick the boat and the number of berths, and the walkway, fingers, gangway and
// piles are laid out for you. Any derived value can be typed over.

import { BEAM, DRAUGHT, WINDAGE, interp, gangwayWidth, walkwayWidth, WALKWAY, GANGWAY_SLOPE, RETURN_PERIOD, FAIRWAY, minDisplacement, USES } from "./codes.js";

export const KINDS = ["concrete", "framed", "modular", "attenuator", "steel"];

/** Narrowest walkway and finger each kind is usually built at (m): stability, not the code minimum, governs. */
export const PRACTICAL = {
  concrete: { walkway: 2.4, finger: 2.0 },
  framed: { walkway: 2.4, finger: 1.0 },
  modular: { walkway: 2.5, finger: 1.5 },
  attenuator: { walkway: 4.0, finger: 2.0 },
  steel: { walkway: 2.4, finger: 1.2 },
};

const SECTION_DEFAULTS = {
  concrete: { D: 1.00, wall: 0.05, deck: 0.09, base: 0.05, fc: 40, density: 24.5, sdl: 0.25, mesh: 252, meshCover: 30 },
  attenuator: { D: 1.80, wall: 0.08, deck: 0.12, base: 0.12, ballast: 0.10, fc: 50, density: 24.5, sdl: 0.25, mesh: 393, meshCover: 40 },
  framed: { frame: "aluminium", deck: "timber", floats: 2, floatW: null, floatH: 0.5, cover: 0.95, frameH: 0.25, sdl: 0.30, frameI: 4.0e-5, frameJoints: "welded", joistSpacing: null, deckSpan: 0.45, timberGrade: "F17", stringer: null },
  steel: { form: "box", D: null, plateDeck: 6, plateBottom: 8, plateSide: 6, stiffener: 600, frames: 1.5, stiffenerShare: 0.3, fill: "eps", grade: 350, corrosion: 1.0, sdl: 0.25,
    tubes: 2, tubeD: null, tubeT: 8, frameH: 0.25, deck: "timber" },
  modular: { cube: 0.4, cubeMass: 7.0, sdl: 0.05, matEI: null, layers: null, ballast: null },
};

export const DEFAULTS = {
  type: "concrete",
  name: "Marina arm A",
  access: "unrestricted",
  water: "sea",
  vessel: { L: 12, kind: "motor", disp: null },
  layout: { berths: 20, accessible: false, sides: 2, moduleLength: 15, walkwayWidth: null, fingerLength: null, fingerWidth: null, gangwayLanding: 3.5, gangwayLength: null,
    shape: "single", arms: 3, armSpacing: null, headLength: null, spineLength: null, berthing: "auto", path: null },
  site: {
    region: "A2", life: 25, importance: 2, Md: 1.0, Ms: 1.0, Mt: 1.0, duration: 1.0,
    HAT: 2.0, LAT: 0.0, surge: 0.6, slr: 0.4, seabed: -4.0, scour: 0.3,
    current: 1.0, Hs: 0.3, Tp: 2.5, debris: false, climate: "good",
  },
  section: {},
  piles: {
    type: "steel", auto: true, spacing: 12, d: 457, t: 12.7, grade: "G350", coating: 0,
    concrete: { shape: "square", b: 450, fc: 50, bars: 8, db: 24, cover: 65, lig: 12, ligS: 150 },
    timber: { D: 400, grade: "F17", phi: 0.75 },
    soil: { type: "sand", phi: 32, gamma: 9, su: 25, ucs: 5, rqd: 50, Em: null, n: 1, h: 3, l2: { type: "clay", h: 3, su: 50, phi: 32, gamma: 9, ucs: 5, rqd: 50 }, l3: { type: "rock", h: 3, ucs: 5, rqd: 50, su: 100, phi: 34, gamma: 10 } },
    h: { section: "310UC118" }, frp: { d: 406, t: 12.7, Ff: 350, Fs: 60, E: 25000, fill: 0, fc: 40 }, cfst: { d: 457, t: 12.7, grade: "G350", fc: 40 },
    arr: 2.5, redundancy: "low", embed: null, guideAbove: 0.0, top: null, autoSpacing: true,
  },
  fender: { k: 400 }, // kN/m, pontoon-mounted rubbing strip / fender stiffness
  design: { use: "marina", freeboardSet: "as3962", tiltLimit: null, chine: true, category: "small", pileDeflection: 0.15, crowd: null, workUdl: null, workPoint: null },
  mooring: { type: "piles", spacing: 12, chainD: null, angle: 45, anchor: "block", slope: null, tideShare: null, autoSpacing: true, armLength: null, armPlan: 30, armHinge: null, armD: null, armT: null },
  seismic: { on: true, Z: 0.08, site: "De", Sp: 1.0, mu: 1.0 },
  connections: { grade: "A4-70", rodsPerSide: 2, rodD: null, guideGap: 0.05 },
  gangway: { material: "aluminium", joints: "welded", depth: null, chord: null, chordT: null, panel: 1.0, dead: 0.6, landingWidth: null, deckDepth: 40, deckSkin: 3, deckPitch: 50 },
};

/** Fingers are lighter than the walkway they hang off. Concrete fingers: a shallower, thinner shell. */
const FINGER_DEFAULTS = {
  concrete: { D: 0.80, wall: 0.04, deck: 0.075, base: 0.04 },
  attenuator: { D: 0.80, wall: 0.04, deck: 0.075, base: 0.04, ballast: 0 },
  framed: { floats: 1, floatW: null }, modular: {},
  steel: { D: null, plateDeck: 5, plateBottom: 6, plateSide: 5, tubes: 2, tubeD: null, tubeT: 6 },
};
export const fingerDefaults = (type) => JSON.parse(JSON.stringify(FINGER_DEFAULTS[type]));

const deep = (o) => JSON.parse(JSON.stringify(o));
function merge(base, over) {
  if (over === null || over === undefined) return base;
  if (typeof base !== "object" || base === null || Array.isArray(base)) return over;
  const out = { ...base };
  for (const k of Object.keys(over)) out[k] = merge(base[k], over[k]);
  return out;
}

/** Fill in everything not given. */
export function complete(p = {}) {
  const type = KINDS.includes(p.type) ? p.type : "concrete";
  const base = deep(DEFAULTS);
  base.type = type;
  base.section = deep(SECTION_DEFAULTS[type]);
  const out = merge(base, p);
  out.type = type;
  out.section = merge(deep(SECTION_DEFAULTS[type]), p.section || {});
  out.finger = merge(deep(FINGER_DEFAULTS[type]), p.finger || {});
  return out;
}

export const sectionDefaults = (type) => deep(SECTION_DEFAULTS[type]);

/** The design vessel, with AS 3962 tables filling in what was not given. */
export function vesselOf(p) {
  if (p.design?.use === "jetski") {
    // a boat length over 5 m is the marina default left in place, not a personal watercraft
    const J = USES.jetski, own = +p.vessel.L > 0 && +p.vessel.L <= 5, L = own ? +p.vessel.L : J.L, k = L / J.L;
    const beam = (own && +p.vessel.beam) || J.beam * k, draught = (own && +p.vessel.draft) || J.draught;
    const disp = (own && +p.vessel.disp) || J.disp * k ** 3;
    return { L, motor: true, beam, draught, draughtAvg: draught, windHead: J.windHead * k * k, windBeam: J.windBeam * k * k, disp, dispEst: J.disp * k ** 3, dispHull: J.disp * k ** 3, dispMin: 0, given: own && !!+p.vessel.disp, Lwl: 0.9 * L, hullDraft: draught, pwc: true };
  }
  const L = +p.vessel.L, motor = p.vessel.kind !== "yacht";
  const beam = +p.vessel.beam || interp(BEAM, L);
  // Table 3.1: the 95th percentile draught is the design draught (depth, keel); the average sets the hull estimate
  const draught = +p.vessel.draft || interp(DRAUGHT, L, motor ? 2 : 4);
  const draughtAvg = +p.vessel.draft || interp(DRAUGHT, L, motor ? 1 : 3);
  const windHead = interp(WINDAGE, L, motor ? 1 : 3), windBeam = interp(WINDAGE, L, motor ? 2 : 4);
  // Displacement estimate when the boat's own figure is not given: block coefficient on the
  // waterline hull (Lwl ≈ 0.88 L, hull draught ≈ 0.55 × the AS 3962 Table 3.1 average draught for power
  // boats, 0.35 for yachts whose keel is most of the draught), and not less than the AS 3962:2020
  // Table 4.6 minimum for berthing (Cl 4.9). Replace with the actual figure.
  const Lwl = 0.88 * L, Th = draughtAvg * (motor ? 0.55 : 0.35), Cb = motor ? 0.42 : 0.40;
  const dispHull = Cb * Lwl * beam * Th * 1.026; // t
  const dispMin = minDisplacement(L);
  const dispEst = Math.max(dispHull, dispMin);
  const disp = +p.vessel.disp || dispEst;
  return { L, motor, beam, draught, draughtAvg, windHead, windBeam, disp, dispEst, dispHull, dispMin, given: !!+p.vessel.disp, Lwl, hullDraft: Th };
}

export const SHAPES = {
  single: "One straight arm",
  L: "Arm with a landward walkway (L)",
  T: "Arm with a T-head",
  comb: "Several arms off a spine walkway",
  U: "Two arms joined by a head (U)",
  custom: "Draw my own",
};

/** The default drawn layout: an arm out from the land, then a turn (m, plan). */
export const DEFAULT_PATH = [[0, 0], [90, 0], [90, 45]];

/** Straight runs of a drawn layout, each snapped to x or y. */
export function runsOf(path) {
  const pts = (Array.isArray(path) && path.length >= 2 ? path : DEFAULT_PATH).map(([x, y]) => [+x || 0, +y || 0]);
  const runs = [];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const dx = x1 - x0, dy = y1 - y0;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) continue;
    const along = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
    runs.push({ x0, y0, along, dir: Math.sign(along === "x" ? dx : dy), len: Math.abs(along === "x" ? dx : dy) });
  }
  return runs;
}

/** The layout derived from the berths and the boat (AS 3962 Cl 3.3 to 3.5, Tables 3.2 and 3.3). */
export function layoutOf(p) {
  const v = vesselOf(p), lay = p.layout;
  const shape = SHAPES[lay.shape] ? lay.shape : "single";
  const use = p.design?.use || "marina";
  const ports = use === "jetski";
  const alongside = !ports && (lay.berthing === "alongside" || (lay.berthing !== "fingers" && !!USES[use]?.alongside));
  const runs = shape === "custom" ? runsOf(lay.path) : null;
  const arms = shape === "comb" ? Math.max(2, Math.min(12, Math.round(+lay.arms || 3))) : shape === "U" ? 2 : shape === "custom" ? runs.length : 1;
  const berths = Math.max(1, Math.round(+lay.berths || 1));
  const perArm = Math.ceil(berths / arms);
  // a pontoon held off a quay by arms berths on its seaward side only
  const sides = p.mooring?.type === "arms" || +lay.sides === 1 ? 1 : 2;
  // single berths between fingers: berth width = beam + 1.0 m (≤ 20 m) or + 1.5 m (Table 3.2);
  // alongside: the boat's length plus 10 % (at least 1 m) along the walkway; jet skis: a port each
  const berthLen = v.L + Math.max(1, 0.1 * v.L);
  const portW = Math.ceil((v.beam + 0.35) * 10) / 10;
  const berthW = ports ? USES.jetski.portGap : alongside ? berthLen : v.beam + (v.L > 20 ? 1.5 : 1.0);
  const fingerW = ports ? (+lay.fingerWidth || Math.max(portW, PRACTICAL[p.type].finger)) : +lay.fingerWidth || Math.max(WALKWAY.fingerWidth, PRACTICAL[p.type].finger);
  const perSide = Math.ceil(perArm / sides);
  const walkLen = alongside ? perSide * berthLen : ports ? perSide * (berthW + fingerW) + berthW : perSide * (berthW + fingerW) + fingerW;
  // AS 3962 Cl 3.5 minimum, or the narrowest this kind of pontoon is usually made, if wider
  const accessible = !!lay.accessible;
  const gw = gangwayWidth(berths, accessible);
  const walkW = +lay.walkwayWidth || Math.max(walkwayWidth(walkLen * arms, accessible, gw), PRACTICAL[p.type].walkway);
  const fingerL = +lay.fingerLength || (ports ? Math.ceil((v.L + 0.4) * 2) / 2 : Math.ceil(WALKWAY.fingerLength * v.L * 2) / 2);
  const slope = accessible ? GANGWAY_SLOPE.accessibleMax : GANGWAY_SLOPE.general;
  const moduleL = Math.max(3, +lay.moduleLength || 15);
  let modules = Math.max(1, Math.ceil(walkLen / moduleL));
  // drawn layout: each run is an arm of its own length; the design arm is the longest run
  const runInfo = runs ? runs.map((r) => ({ ...r, modules: Math.max(1, Math.round(r.len / moduleL)) })) : null;
  if (runInfo) modules = Math.max(...runInfo.map((r) => r.modules));
  const armLen = modules * moduleL;
  // arms side by side: boats on facing sides of the gap need a fairway of 1.5 L between their sterns
  const reach = 0.6 + v.L;                       // boat stern from the walkway edge
  const fairwayNeed = FAIRWAY.factor * v.L;
  const spacingMin = walkW + (sides === 2 ? 2 : 1) * reach + fairwayNeed;
  const multi = shape === "comb" || shape === "U";
  const armSpacing = multi ? (+lay.armSpacing || Math.ceil(spacingMin)) : 0;
  const fairway = multi ? armSpacing - walkW - (sides === 2 ? 2 : 1) * reach : null;
  const round = (len) => Math.max(1, Math.ceil(len / moduleL)) * moduleL;
  let spine = null, head = null;
  if (shape === "comb") spine = { len: round(+lay.spineLength || (arms - 1) * armSpacing + walkW) };
  if (shape === "L") spine = { len: round(+lay.spineLength || fingerL + walkW + reach) };
  if (shape === "T") head = { len: round(+lay.headLength || 2 * fingerL + walkW) };
  if (shape === "U") head = { len: round(+lay.headLength || armSpacing + walkW) };
  if (spine) spine.modules = spine.len / moduleL;
  if (head) head.modules = head.len / moduleL;
  // drawn layout: berths that fit along each run, fingers both sides (or one), as in the arm
  let runTotal = null, runBerths = null;
  if (runInfo) {
    const pitch = alongside ? berthLen : berthW + fingerW;
    for (const r of runInfo) { r.lenM = r.modules * moduleL; r.perSide = Math.max(0, Math.floor((r.lenM - (alongside ? 0 : fingerW)) / pitch)); }
    runTotal = runInfo.reduce((t, r) => t + r.lenM, 0);
    runBerths = runInfo.reduce((t, r) => t + r.perSide * sides, 0);
  }
  const design = runInfo ? runInfo.reduce((a, r) => (r.lenM > a.lenM ? r : a), runInfo[0]) : null;
  const perSideD = design ? Math.max(1, design.perSide) : perSide;
  const fingersEach = alongside ? 0 : ports ? perSide : perSide + 1;
  return {
    alongside, ports, fingers: !alongside, use, berthLen, runs: runInfo, runBerths,
    v, shape, arms, perArm: design ? perSideD * sides : perArm, berths: runInfo ? runBerths : berths, sides, berthW, fingerW, fingerL, perSide: perSideD, walkLen: armLen, walkNeeded: walkLen, walkW,
    gangwayW: gw, slope, accessible, moduleL, modules, armSpacing, fairway, fairwayNeed, spine, head,
    totalWalk: runInfo ? runTotal : armLen * arms + (spine ? spine.len : 0) + (head ? head.len : 0),
    totalModules: runInfo ? runInfo.reduce((t, r) => t + r.modules, 0) : modules * arms + (spine ? spine.modules : 0) + (head ? head.modules : 0),
    totalFingers: runInfo ? (alongside ? 0 : runInfo.reduce((t, r) => t + (r.perSide + (ports ? 0 : r.perSide > 0 ? 1 : 0)) * sides, 0)) : fingersEach * sides * arms,
  };
}

/** Return period (years) for strength wind, from AS/NZS 1170.0 Table F2. */
export function returnPeriod(p) {
  const lives = [5, 25, 50, 100];
  const life = lives.find((l) => +p.site.life <= l) || 100;
  return RETURN_PERIOD[life][Math.min(4, Math.max(1, +p.site.importance || 2))];
}
