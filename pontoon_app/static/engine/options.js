// Options side by side: the same boats, site and layout designed as every kind of pontoon on
// every kind of mooring, so the choice between them rests on the checks and the quantities.

import { analyse } from "./analyse.js";
import { complete, sectionDefaults, fingerDefaults } from "./project.js";
import { KIND_NAMES } from "./model.js";
import { CHAIN } from "./codes.js";

export const MOORINGS = [
  ["steel", "Steel tube piles"],
  ["concrete", "Precast concrete piles"],
  ["timber", "Timber piles"],
  ["hpile", "Steel H-piles"],
  ["cfst", "Concrete-filled steel tubes"],
  ["frp", "FRP composite piles"],
  ["chains", "Chains and anchors"],
  ["elastic", "Elastic mooring lines"],
  ["arms", "Fixed arms to the quay"],
];
const fmt = (v) => (Math.round(v * 10) / 10).toString();
const LINES = ["chains", "elastic", "arms"];

/** Every pontoon kind × mooring, starting from the project as it stands. */
export function variants(project) {
  const p = complete(project);
  const out = [];
  for (const type of ["concrete", "framed", "modular", "attenuator", "steel"]) {
    for (const [m, mName] of MOORINGS) {
      const same = type === p.type;
      const q = complete({
        ...p, type,
        section: same ? p.section : sectionDefaults(type),
        finger: same ? p.finger : fingerDefaults(type),
        layout: same ? p.layout : { ...p.layout, walkwayWidth: null, fingerWidth: null },
        mooring: { ...p.mooring, type: LINES.includes(m) ? m : "piles" },
        piles: LINES.includes(m) ? p.piles : { ...p.piles, type: m, auto: m === p.piles.type && !LINES.includes(p.mooring.type) ? p.piles.auto : true },
      });
      const current = same && (LINES.includes(m) ? p.mooring.type === m : !LINES.includes(p.mooring.type) && p.piles.type === m);
      out.push({ key: `${type}:${m}`, type, mooring: m, label: `${KIND_NAMES[type]} · ${mName}`, current, project: q });
    }
  }
  return out;
}

/** The numbers worth comparing, from one analysis. */
export function summarise(r) {
  const L = r.layout, P = r.piles, p = r.project;
  const fails = r.checks.filter((c) => !c.pass);
  const fingers = L.totalFingers;
  const deck = L.walkW * L.totalWalk + L.fingerW * L.fingerL * fingers;
  const concrete = (p.type === "concrete" || p.type === "attenuator")
    ? r.floats.walkway.sec.parts.concA * L.totalWalk + (r.floats.finger.sec.parts.concA || 0) * L.fingerL * fingers : 0;
  // pontoon weight in air (t): dead load of walkway and fingers
  const pontoonT = (r.floats.walkway.sec.w * L.totalWalk + r.floats.finger.sec.w * L.fingerL * fingers) / 9.80665;
  let moor;
  if (P.type === "chains") {
    const len = 2 * P.total * P.chainLen;
    const anchorConc = P.block.kind === "block" ? 2 * P.total * P.block.side ** 3 : 0;
    const anchorSteel = P.block.kind === "drag" ? (2 * P.total * (P.anchor?.mass || 0)) / 1000 : P.block.kind === "screw" ? 2 * P.total * 0.15 : 0;
    moor = { desc: `${2 * P.total} × Ø${P.d} chain, ${P.block.kind} anchors`, count: 2 * P.total, length: len, steelT: (len * CHAIN.mass(P.d)) / 1000 + anchorSteel, concreteM3: anchorConc, timberT: 0 };
  } else if (P.type === "elastic") {
    const len = 2 * P.total * P.Le;
    moor = { desc: `${2 * P.total} elastic lines, ${P.count} × ${P.F} kN units`, count: 2 * P.total, length: len, steelT: P.block.kind === "drag" ? (2 * P.total * (P.anchor?.mass || 0)) / 1000 : 0, concreteM3: P.block.kind === "block" ? 2 * P.total * P.block.side ** 3 : 0, timberT: 0 };
  } else if (P.type === "arms") {
    const w = (Math.PI * (P.d - P.t) * P.t * 7.85) / 1e6; // t/m
    const len = 2 * P.total * P.La;
    moor = { desc: `${2 * P.total} × CHS ${P.d} × ${P.t} arms, ${fmt(P.La)} m`, count: 2 * P.total, length: len, steelT: len * w, concreteM3: 0, timberT: 0 };
  } else {
    const len = (P.pileTop - P.toe) * P.total;
    const k = P.ps.kind, D = P.ps.D;
    const tw = (+(k === "cfst" ? p.piles.cfst?.t : p.piles.frp?.t) || 12.7) / 1000, core = (Math.PI / 4) * (D - 2 * tw) ** 2;
    const shell = (rho) => Math.PI * (D - tw) * tw * rho; // t/m of a tube wall
    const steelT = k === "steel" || k === "hpile" ? len * P.ps.mass : k === "cfst" ? len * shell(7.85) : 0;
    const concM3 = k === "concrete" ? len * (P.ps.mass / 2.5) : k === "cfst" || (k === "frp" && P.ps.fill) ? len * core : 0;
    const timberT = k === "timber" ? len * P.ps.mass : 0;
    const frpT = k === "frp" ? len * shell(1.9) : 0;
    moor = { desc: `${P.total} × ${P.ps.desc.split(",")[0]}`, count: P.total, length: len, steelT, concreteM3: concM3, timberT, frpT, spacing: +p.piles.spacing, spacingClosed: !!P.spacingClosed };
  }
  moor.massT = moor.steelT + 2.4 * moor.concreteM3 + moor.timberT + (moor.frpT || 0);
  return {
    pass: r.pass, fails: fails.length, failNames: fails.slice(0, 3).map((c) => `${c.group}: ${c.name}`),
    worst: r.worst ? { ratio: r.worst.ratio, name: `${r.worst.group}: ${r.worst.name}` } : null,
    walkW: L.walkW, fingerW: L.fingerW, freeboard: r.floats.walkway.freeboardDL, deck, concrete, pontoonT,
    moor, gangway: r.gangway.length, sway: r.dyn.sway, heave: r.dyn.heave,
    auto: L.auto || {},
  };
}

/** Run every option (slow: a full design each); calls back after each so a page can fill in. */
export function compare(project, onEach) {
  const rows = [];
  for (const v of variants(project)) {
    let row;
    try { row = { ...v, project: undefined, s: summarise(analyse(v.project)) }; }
    catch (e) { row = { ...v, project: undefined, error: String((e && e.message) || e) }; }
    rows.push(row);
    if (onEach) onEach(row, rows.length);
  }
  return rows;
}
