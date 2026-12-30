// Pontoon — the page: a few inputs on the left, the live design on the right.
// Every change recalculates in a worker and redraws; projects save themselves.
import { complete, sectionDefaults, fingerDefaults, SHAPES, DEFAULT_PATH, runsOf } from "../engine/project.js";
import { KIND_NAMES } from "../engine/model.js";
import { REGIONS, REF, STEEL, TIMBER, CORROSION, PHI_GB, SPECTRUM, CHAIN, ALUMINIUM, DESIGN_LIFE, SLS, BOLT, GANGWAY_SLS, ANCHOR, FAIRWAY, RESTRAINT, HANDRAIL, PIN, GANGWAY_ROLLER, SHACKLE, ALLOYS, H_SECTIONS, FRP, CFST, SCREW, DRAG, ELASTIC, ARMS, USES } from "../engine/codes.js";
import { exportIFC } from "../engine/ifc.js";
import { buildSheets, schedulesCSV } from "../engine/drawings.js";
import { toSVG, toPDF, toDXF } from "../engine/sheetout.js";
import { heelSVG, pileSVG, chainSVG, lineSVG, esc } from "./section.js";

const T = window.__PONTOON || { api: "api", base: "./", static: "static/", openId: null };
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fx = (v, d = 2) => (Number.isFinite(v) ? (+v.toFixed(d)).toLocaleString(undefined, { maximumFractionDigits: d }) : "–");
const mm = (m) => `${fx(m * 1000, 0)} mm`;
const LINE_TYPES = ["chains", "elastic", "arms"];
/** Held by guide piles (not chains, elastic lines or arms). */
const onPiles = (p) => !LINE_TYPES.includes(p.mooring.type);
const MOOR_NAMES = { piles: "guide piles", chains: "chains", elastic: "elastic lines", arms: "fixed arms" };
const PILE_NAMES = { steel: "steel tube", concrete: "precast concrete", timber: "timber", hpile: "steel H-pile", frp: "FRP composite", cfst: "concrete-filled tube" };

const state = {
  project: null, id: null, version: null, result: null,
  view: "layout", level: "HAT", mode: 2, tab: "checks", open: new Set(), verify: null, offline: false,
};

function get(obj, path) { return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj); }
function set(obj, path, v) {
  const ks = path.split(".");
  let o = obj;
  for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null || typeof o[ks[i]] !== "object") o[ks[i]] = {}; o = o[ks[i]]; }
  o[ks[ks.length - 1]] = v;
}

let toastTimer;
function toast(text, bad) {
  const t = $(".toast");
  t.textContent = text;
  t.classList.toggle("error", !!bad);
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), bad ? 6000 : 2600);
}

// theme switch, shared with the rest of the site
(() => {
  const LABELS = { system: "Auto", light: "Light", dark: "Dark" }, NEXT = { system: "light", light: "dark", dark: "system" };
  const cur = () => { try { return localStorage.getItem("pm-theme") || "system"; } catch (e) { return "system"; } };
  const apply = (t) => {
    if (t === "system") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", t);
    const b = $("[data-theme-toggle]"); if (b) b.textContent = LABELS[t];
  };
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest("[data-theme-toggle]")) return;
    const t = NEXT[cur()] || "light";
    try { localStorage.setItem("pm-theme", t); } catch (e) { /* private mode */ }
    apply(t);
    if (state.result) renderView();
  });
  apply(cur());
})();

// ------------------------------------------------------------------ the inputs

const ICONS = {
  boat: '<path d="M2 12h16l-3 4H5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 3v9M10 4l5 6h-5" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  water: '<path d="M1 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0M1 13c2-2 4-2 6 0s4 2 6 0 4-2 6 0" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  pontoon: '<rect x="2" y="7" width="16" height="5" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M1 15c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  pile: '<rect x="8" y="2" width="4" height="16" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M2 13h16" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2 2"/>',
  design: '<path d="M4 16l4-4 3 3 6-8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13 7h4v4" fill="none" stroke="currentColor" stroke-width="1.8"/>',
};
const icon = (k) => `<svg class="icon" viewBox="0 0 20 20" aria-hidden="true">${ICONS[k] || ""}</svg>`;

const KINDS = [
  ["concrete", "Concrete", '<rect x="4" y="9" width="46" height="10" rx="1.5" fill="currentColor" opacity=".25" stroke="currentColor" stroke-width="2"/><path d="M2 17c4-2 8-2 12 0s8 2 12 0 8-2 12 0 8 2 12 0" fill="none" stroke="#2a78d6" stroke-width="2"/>'],
  ["framed", "Framed", '<rect x="4" y="7" width="46" height="3" fill="currentColor"/><rect x="7" y="11" width="12" height="8" rx="2" fill="currentColor" opacity=".55"/><rect x="35" y="11" width="12" height="8" rx="2" fill="currentColor" opacity=".55"/><path d="M2 17c4-2 8-2 12 0s8 2 12 0 8-2 12 0 8 2 12 0" fill="none" stroke="#2a78d6" stroke-width="2"/>'],
  ["modular", "Modular", '<g fill="currentColor" opacity=".5"><rect x="4" y="10" width="8" height="8" rx="1.5"/><rect x="13" y="10" width="8" height="8" rx="1.5"/><rect x="22" y="10" width="8" height="8" rx="1.5"/><rect x="31" y="10" width="8" height="8" rx="1.5"/><rect x="40" y="10" width="8" height="8" rx="1.5"/></g><path d="M2 17c4-2 8-2 12 0s8 2 12 0 8-2 12 0 8 2 12 0" fill="none" stroke="#2a78d6" stroke-width="2"/>'],
  ["steel", "Steel", '<rect x="4" y="8" width="46" height="11" rx="1" fill="#5b6470" opacity=".55" stroke="currentColor" stroke-width="2"/><path d="M14 8v11M27 8v11M40 8v11" stroke="currentColor" stroke-width="1.2" opacity=".6"/><path d="M2 17c4-2 8-2 12 0s8 2 12 0 8-2 12 0 8 2 12 0" fill="none" stroke="#2a78d6" stroke-width="2"/>'],
  ["attenuator", "Attenuator", '<rect x="8" y="5" width="38" height="18" rx="1.5" fill="currentColor" opacity=".25" stroke="currentColor" stroke-width="2"/><path d="M2 13c3-3 6-3 8 0M44 14c2-1 4-1 8 0" fill="none" stroke="#2a78d6" stroke-width="2"/>'],
];

const auto = (key) => (p) => {
  const r = state.result;
  if (!r) return "";
  const m = { walkW: r.layout.walkW, fingerW: r.layout.fingerW, fingerL: r.layout.fingerL, glen: r.gangway.length, disp: r.vessel.dispEst, armSpacing: r.layout.armSpacing, landing: r.gangwayDesign?.landing.B, gdepth: r.gangwayDesign?.h, gchord: r.gangwayDesign?.chord?.b, gchordT: r.gangwayDesign?.chord?.t, ballast: r.layout.auto?.ballast, top: r.piles?.pileTop, joists: r.frames?.walkway?.spacing, gdead: r.gangwayDesign?.G, tubeD: r.layout.auto?.tubeD, boxD: r.layout.auto?.boxD, mspacing: r.piles?.type !== "piles" ? r.piles?.spacing : undefined, slope: r.piles?.slope ? (r.piles.slope * 180) / Math.PI : undefined, armLength: r.piles?.La, armHinge: r.piles?.hinge };
  if (key === "layers") return r.layout.auto?.layers ? `auto: ${r.layout.auto.layers === 2 ? "two layers" : "one layer"}` : "";
  if (key === "gdead") return r.gangwayDesign && r.gangwayDesign.G > +p.gangway.dead + 1e-9 ? `raised to ${fx(r.gangwayDesign.G, 2)} kPa, the designed self-weight` : "";
  if (key === "spacing") return r.piles?.spacingClosed ? `closed to ${fx(r.piles.spacing, 1)} m to make it work` : "";
  if (key === "gtype") return r.gangwayDesign ? `designed as a ${r.gangwayDesign.type === "beam" ? "beam" : "truss"} gangway` : "";
  if (key === "use") { const U = USES[p.design.use]; return U && U.crowd ? `crowd ${U.crowd} kPa (AS/NZS 1170.1 C5)` : ""; }
  return Number.isFinite(m[key]) ? `auto: ${fx(m[key], key === "disp" || key === "ballast" ? 1 : key === "gchord" || key === "gchordT" ? 0 : 2)}${key === "ballast" ? " kPa" : ""}` : "";
};

function sectionItems(p) {
  if (p.type === "concrete" || p.type === "attenuator") return [
    { k: "section.D", l: "Depth of the pontoon", u: "m", min: 0.4, max: 3, step: 0.05, slider: true },
    { k: "section.wall", l: "Wall thickness", u: "m", min: 0.03, max: 0.3, step: 0.005 },
    { k: "section.deck", l: "Deck thickness", u: "m", min: 0.05, max: 0.3, step: 0.005 },
    { k: "section.base", l: "Base thickness", u: "m", min: 0.03, max: 0.3, step: 0.005 },
    ...(p.type === "attenuator" ? [{ k: "section.ballast", l: "Concrete ballast in the base", sub: "lowers G, deepens the draft", u: "m", min: 0, max: 1, step: 0.05 }] : []),
    { k: "section.fc", l: "Concrete strength f'c", u: "MPa", min: 32, max: 65, step: 1, picks: [40, 50] },
    { k: "section.mesh", l: "Mesh in deck and base", sub: "SL82 = 252, SL92 = 318, SL102 = 393", u: "mm²/m", min: 100, max: 1500, step: 1, picks: [179, 252, 318, 393] },
    { k: "finger.D", l: "Finger depth", u: "m", min: 0.4, max: 2, step: 0.05 },
  ];
  if (p.type === "framed") return [
    { kind: "seg", k: "section.frame", l: "Frame", options: [["aluminium", "Aluminium"], ["steel", "Galv. steel"], ["timber", "Timber"]] },
    { kind: "seg", k: "section.frameJoints", l: "Frame joints", options: [["welded", "Welded"], ["bolted", "Bolted"]], show: (p) => (p.section.frame || "aluminium") === "aluminium" },
    { kind: "select", k: "section.timberGrade", l: "Timber stress grade", options: Object.keys(TIMBER.grades).map((k) => [k, k]), show: (p) => p.section.frame === "timber" },
    { kind: "seg", k: "section.deck", l: "Decking", options: [["timber", "Timber"], ["composite", "Composite"], ["aluminium", "Aluminium"], ["concrete", "Concrete panels"]] },
    { k: "section.joistSpacing", l: "Joist spacing", sub: auto("joists"), u: "m", min: 0.3, max: 1.5, step: 0.05, blank: true },
    { k: "section.deckSpan", l: "Composite board rated span", sub: "from the supplier", u: "m", min: 0.2, max: 1.2, step: 0.05, show: (p) => p.section.deck === "composite" },
    { k: "section.floats", l: "Floats across the walkway", u: "", min: 1, max: 4, step: 1, picks: [1, 2, 3] },
    { k: "section.floatH", l: "Float depth", u: "m", min: 0.2, max: 1.2, step: 0.05, slider: true },
    { k: "section.cover", l: "Floats cover this much of the length", u: "", min: 0.3, max: 1, step: 0.05 },
    { k: "section.frameH", l: "Frame depth above the floats", u: "m", min: 0.05, max: 0.6, step: 0.05 },
  ];
  if (p.type === "steel") return [
    { kind: "seg", k: "section.form", l: "Build", options: [["box", "Welded steel box"], ["tubes", "Steel tubes under a deck"]] },
    { k: "section.D", l: "Box depth", sub: auto("boxD"), u: "m", min: 0.4, max: 2.5, step: 0.05, blank: true, slider: true, show: (p) => (p.section.form || "box") === "box" },
    { k: "section.plateDeck", l: "Deck plate", u: "mm", min: 4, max: 20, step: 1, picks: [5, 6, 8], show: (p) => (p.section.form || "box") === "box" },
    { k: "section.plateBottom", l: "Bottom plate", u: "mm", min: 4, max: 25, step: 1, picks: [6, 8, 10], show: (p) => (p.section.form || "box") === "box" },
    { k: "section.plateSide", l: "Side plates", u: "mm", min: 4, max: 20, step: 1, picks: [5, 6, 8], show: (p) => (p.section.form || "box") === "box" },
    { k: "section.stiffener", l: "Stiffener spacing", u: "mm", min: 300, max: 1200, step: 50, show: (p) => (p.section.form || "box") === "box" },
    { kind: "seg", k: "section.fill", l: "Inside the box", options: [["eps", "EPS-filled"], ["air", "Air (watertight bulkheads)"]], show: (p) => (p.section.form || "box") === "box" },
    { k: "section.tubes", l: "Tubes across the walkway", u: "", min: 1, max: 4, step: 1, picks: [1, 2, 3], show: (p) => p.section.form === "tubes" },
    { k: "section.tubeD", l: "Tube diameter", sub: auto("tubeD"), u: "m", min: 0.3, max: 2, step: 0.05, blank: true, show: (p) => p.section.form === "tubes" },
    { k: "section.tubeT", l: "Tube wall", u: "mm", min: 4, max: 20, step: 1, show: (p) => p.section.form === "tubes" },
    { kind: "seg", k: "section.deck", l: "Decking", options: [["timber", "Timber"], ["composite", "Composite"], ["aluminium", "Aluminium"], ["concrete", "Concrete panels"]], show: (p) => p.section.form === "tubes" },
    { k: "section.corrosion", l: "Corrosion allowance on each face", u: "mm", min: 0, max: 4, step: 0.5 },
  ];
  return [
    { k: "section.cube", l: "Cube height", u: "m", min: 0.3, max: 0.6, step: 0.05, picks: [0.4, 0.5] },
    { k: "section.cubeMass", l: "Mass of one 500 × 500 cube", u: "kg", min: 3, max: 15, step: 0.1 },
    { kind: "select", k: "section.layers", l: "Layers of cubes", sub: auto("layers"), options: [["", "Auto (fewest that pass)"], ["1", "One layer"], ["2", "Two layers"]] },
    { k: "section.ballast", l: "Ballast low in the cubes", sub: auto("ballast"), u: "kPa", min: 0, max: 3, step: 0.1, blank: true },
  ];
}

/** Inputs for one ground layer: its type and strength, and its thickness when another layer lies below. */
function soilItems(base, name, layer, hasBelow, shown = () => true) {
  const t = (p) => layer(p).type || "sand", on = (p) => shown(p);
  return [
    { kind: "seg", k: `${base}.type`, l: name, options: [["sand", "Sand"], ["clay", "Clay"], ["rock", "Rock"]], show: on },
    { k: `${base}.h`, l: `${name} thickness`, u: "m", min: 0.5, max: 40, step: 0.5, show: (p) => on(p) && hasBelow(p) },
    { k: `${base}.phi`, l: "Friction angle φ'", u: "°", min: 25, max: 42, step: 1, picks: [28, 32, 36], show: (p) => on(p) && t(p) === "sand" },
    { k: `${base}.gamma`, l: "Submerged unit weight γ'", u: "kN/m³", min: 5, max: 12, step: 0.5, show: (p) => on(p) && t(p) === "sand" },
    { k: `${base}.su`, l: "Undrained shear strength su", u: "kPa", min: 5, max: 400, step: 1, picks: [10, 25, 50, 100], show: (p) => on(p) && t(p) === "clay" },
    { k: `${base}.ucs`, l: "Rock strength (UCS)", sub: "Reese 1997 weak rock", u: "MPa", min: 0.5, max: 50, step: 0.5, picks: [1, 5, 10, 25], show: (p) => on(p) && t(p) === "rock" },
    { k: `${base}.rqd`, l: "RQD", u: "%", min: 0, max: 100, step: 5, show: (p) => on(p) && t(p) === "rock" },
    { k: `${base}.Em`, l: "Rock mass modulus Em", sub: "blank: 100 × UCS", u: "MPa", min: 50, max: 20000, step: 50, blank: true, show: (p) => on(p) && t(p) === "rock" },
  ];
}
function groundName(p) {
  const S = p.piles.soil, n = Math.max(1, Math.min(3, +S.n || 1));
  return [S, S.l2, S.l3].slice(0, n).map((l) => (l && l.type) || "sand").join(" over ");
}

/** The drawn layout: a plan you click to add straight runs to, snapped square. */
function pathEditor(p) {
  const pts = Array.isArray(p.layout.path) && p.layout.path.length >= 2 ? p.layout.path : DEFAULT_PATH;
  const W = 320, H = 210, xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  let x0 = Math.min(...xs) - 20, x1 = Math.max(...xs) + 20, y0 = Math.min(...ys) - 20, y1 = Math.max(...ys) + 20;
  const sc = Math.max((x1 - x0) / W, (y1 - y0) / H, 0.3);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  x0 = cx - (W / 2) * sc; y1 = cy + (H / 2) * sc;
  const X = (x) => (x - x0) / sc, Y = (y) => (y1 - y) / sc;
  const step = sc * W > 300 ? 50 : 10;
  let grid = "";
  for (let g = Math.ceil(x0 / step) * step; g <= x0 + W * sc; g += step) grid += `<line x1="${X(g).toFixed(1)}" x2="${X(g).toFixed(1)}" y1="0" y2="${H}"/>`;
  for (let g = Math.ceil((y1 - H * sc) / step) * step; g <= y1; g += step) grid += `<line y1="${Y(g).toFixed(1)}" y2="${Y(g).toFixed(1)}" x1="0" x2="${W}"/>`;
  const runs = runsOf(pts), total = runs.reduce((t, r) => t + r.len, 0);
  const poly = pts.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(" ");
  return `<div class="f wide"><span class="lab">Draw the walkway<small>click the plan to add a straight run from the last point; grid ${step} m</small></span>
    <svg class="pathed" data-path viewBox="0 0 ${W} ${H}" data-x0="${x0}" data-y1="${y1}" data-sc="${sc}" role="img" aria-label="Walkway plan, click to add a run">
      <rect width="${W}" height="${H}" fill="var(--surface-2, rgba(127,127,127,.06))"/><g stroke="var(--grid)" stroke-width="1">${grid}</g>
      <polyline points="${poly}" fill="none" stroke="var(--accent, #2a78d6)" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>
      ${pts.map(([x, y], i) => `<circle cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="${i ? 3.5 : 5}" fill="${i ? "var(--ink)" : "#e34948"}"/>`).join("")}
      <text x="${(X(pts[0][0]) + 6).toFixed(1)}" y="${(Y(pts[0][1]) - 6).toFixed(1)}" class="lbl sm">gangway</text>
    </svg>
    <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn btn-ghost btn-sm" data-path-undo ${pts.length <= 2 ? "disabled" : ""}>Undo point</button><button type="button" class="btn btn-ghost btn-sm" data-path-reset>Start again</button>
    <span class="note">${runs.length} run${runs.length > 1 ? "s" : ""}, ${fx(total, 0)} m: ${runs.map((r) => `${fx(r.len, 0)} m`).join(" + ")}</span></div></div>`;
}
function onPathClick(ev, svg) {
  const p = state.project, R = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal, sx = vb.width / R.width, sy = vb.height / R.height;
  const px = (ev.clientX - R.left) * sx, py = (ev.clientY - R.top) * sy;
  const sc = +svg.dataset.sc, x = +svg.dataset.x0 + px * sc, y = +svg.dataset.y1 - py * sc;
  const pts = (Array.isArray(p.layout.path) && p.layout.path.length >= 2 ? p.layout.path : DEFAULT_PATH).map((q) => [...q]);
  const [lx, ly] = pts[pts.length - 1];
  const dx = x - lx, dy = y - ly, snap = (v) => Math.round(v / 5) * 5;
  const next = Math.abs(dx) >= Math.abs(dy) ? [lx + snap(dx), ly] : [lx, ly + snap(dy)];
  if (next[0] === lx && next[1] === ly) return;
  pts.push(next);
  p.layout.path = pts;
  changed(true);
}

function spec(p) {
  return [
    { g: "Boats & berths", icon: "boat", open: true, sum: (p) => p.design.use === "jetski" ? `${p.layout.berths} jet ski ports` : p.design.use === "ferry" ? `ferry landing · ${p.vessel.L} m vessel` : p.design.use === "work" ? `work pontoon · ${p.vessel.L} m boats` : `${p.layout.berths} × ${p.vessel.L} m ${p.vessel.kind === "yacht" ? "yachts" : "boats"}`, items: [
      { kind: "select", k: "design.use", l: "Use", sub: auto("use"), options: [["marina", "Marina berths"], ["ferry", "Ferry / passenger landing"], ["jetski", "Jet ski dock (drive-on ports)"], ["work", "Work / service pontoon"], ["launching", "Rowing / launching (Cl 4.13.2.2)"]] },
      { k: "vessel.L", l: "Design boat length", sub: (p) => (p.design.use === "jetski" ? "jet skis: 3.5 m unless you give 5 m or less" : ""), u: "m", min: 2.5, max: 50, step: 0.5, slider: true, picks: [8, 10, 12, 15, 20, 25] },
      { kind: "seg", k: "vessel.kind", l: "Boats", options: [["motor", "Motor"], ["yacht", "Yacht"]], show: (p) => p.design.use !== "jetski" },
      { kind: "seg", k: "layout.berthing", l: "Boats berth", options: [["auto", "Auto"], ["fingers", "Between fingers"], ["alongside", "Alongside the walkway"]], show: (p) => p.design.use !== "jetski" },
      { k: "design.crowd", l: "Crowd load on the deck", sub: "blank: 5 kPa (AS/NZS 1170.1 C5)", u: "kPa", min: 3, max: 10, step: 0.5, blank: true, show: (p) => p.design.use === "ferry" },
      { k: "design.workUdl", l: "Working load on the deck", sub: "blank: 5 kPa", u: "kPa", min: 2, max: 20, step: 0.5, blank: true, show: (p) => p.design.use === "work" },
      { k: "design.workPoint", l: "Point load (trolley, small crane outrigger)", sub: "blank: 10 kN", u: "kN", min: 2, max: 100, step: 1, blank: true, show: (p) => p.design.use === "work" },
      { k: "layout.berths", l: "Number of berths", u: "", min: 1, max: 200, step: 1, slider: true, picks: [10, 20, 40, 60] },
      { kind: "seg", k: "layout.sides", l: "Berths on", options: [["2", "Both sides"], ["1", "One side"]], num: true, show: (p) => p.mooring.type !== "arms" },
      { kind: "toggle", k: "layout.accessible", l: "Accessible marina berths (AS 3962 Cl 3.5 to 3.8)" },
      { kind: "select", k: "layout.shape", l: "Layout", options: Object.entries(SHAPES) },
      { k: "layout.arms", l: "Number of arms", u: "", min: 2, max: 12, step: 1, picks: [2, 3, 4, 6], show: (p) => p.layout.shape === "comb" },
      { k: "layout.armSpacing", l: "Arm spacing", sub: auto("armSpacing"), u: "m", min: 10, max: 200, step: 0.5, blank: true, show: (p) => p.layout.shape === "comb" || p.layout.shape === "U" },
      { kind: "path", k: "layout.path", l: "Draw the walkway", show: (p) => p.layout.shape === "custom" },
      { kind: "seg", k: "access", l: "Access (AS 3962 Cl 4.3)", options: [["unrestricted", "Public / marina"], ["restricted", "Private (1–2 boats)"]] },
    ] },
    { g: "Site", icon: "water", open: true, sum: (p) => `HAT ${p.site.HAT} · Hs ${p.site.Hs} m · ${p.site.region}`, items: [
      { kind: "select", k: "site.region", l: "Wind region (AS/NZS 1170.2)", options: Object.keys(REGIONS).filter((k) => k !== "src").map((k) => [k, REGIONS[k].name]) },
      { k: "site.HAT", l: "Highest astronomical tide", u: "m CD", min: 0, max: 12, step: 0.05 },
      { k: "site.LAT", l: "Lowest astronomical tide", u: "m CD", min: -2, max: 2, step: 0.05 },
      { k: "site.seabed", l: "Seabed level", u: "m CD", min: -40, max: 0, step: 0.1, slider: true },
      { k: "site.Hs", l: "Design wave Hs (1 in 50 y)", u: "m", min: 0, max: 3, step: 0.05, slider: true, picks: [0.25, 0.4, 0.6, 1.0] },
      { k: "site.Tp", l: "Wave period Tp", u: "s", min: 1, max: 15, step: 0.1 },
      { k: "site.current", l: "Current", sub: "AS 3962 uses at least 1.0 m/s", u: "m/s", min: 0, max: 4, step: 0.1 },
      { kind: "seg", k: "water", l: "Water", options: [["sea", "Sea (1026 kg/m³)"], ["fresh", "Fresh (1000)"]] },
      { k: "site.surge", l: "Storm surge", u: "m", min: 0, max: 3, step: 0.05 },
      { k: "site.slr", l: "Sea level rise over the life", u: "m", min: 0, max: 1.5, step: 0.05 },
      { k: "site.scour", l: "Scour at the piles", u: "m", min: 0, max: 3, step: 0.1 },
      { kind: "toggle", k: "site.debris", l: "Flood debris (estuary with a catchment)" },
    ] },
    { g: "Pontoon", icon: "pontoon", open: true, sum: (p) => KIND_NAMES[p.type], items: [
      { k: "layout.walkwayWidth", l: "Walkway width", sub: auto("walkW"), u: "m", min: 1.5, max: 8, step: 0.1, blank: true },
      { k: "layout.fingerWidth", l: "Finger width", sub: auto("fingerW"), u: "m", min: 0.6, max: 3, step: 0.1, blank: true },
      { k: "layout.fingerLength", l: "Finger length", sub: auto("fingerL"), u: "m", min: 3, max: 40, step: 0.5, blank: true },
      { k: "layout.moduleLength", l: "Module length", u: "m", min: 3, max: 30, step: 0.5, picks: [10, 12, 15, 20] },
      ...sectionItems(p),
      { k: "section.sdl", l: "Walers, fenders and services", u: "kPa", min: 0, max: 2, step: 0.05 },
      { k: "layout.gangwayLanding", l: "Gangway landing level", u: "m CD", min: -2, max: 12, step: 0.05 },
      { k: "layout.gangwayLength", l: "Gangway length", sub: auto("glen"), u: "m", min: 3, max: 40, step: 0.5, blank: true },
    ] },
    { g: "Gangway & connections", icon: "design", sum: (p) => `${p.gangway.material === "steel" ? "steel" : `aluminium ${p.gangway.alloy || "6061-T6"}`} ${p.gangway.type && p.gangway.type !== "auto" ? p.gangway.type + " " : ""}gangway · M-rods ${p.connections.grade}`, items: [
      { kind: "seg", k: "gangway.material", l: "Gangway", options: [["aluminium", "Aluminium"], ["steel", "Galv. steel"]] },
      { kind: "select", k: "gangway.alloy", l: "Alloy", options: Object.entries(ALLOYS).filter(([k]) => k !== "src" && k !== "check").map(([k, a]) => [k, a.name]), show: (p) => p.gangway.material !== "steel" },
      { kind: "seg", k: "gangway.type", l: "Structure", sub: auto("gtype"), options: [["auto", "Auto"], ["truss", "Truss"], ["beam", "Beam (short spans)"]] },
      { kind: "seg", k: "gangway.joints", l: "Gangway joints", options: [["welded", "Welded"], ["bolted", "Bolted"]], show: (p) => p.gangway.material !== "steel" },
      { k: "gangway.depth", l: "Truss depth (handrail height)", sub: auto("gdepth"), u: "m", min: 0.6, max: 2, step: 0.05, blank: true, show: (p) => p.gangway.type !== "beam" },
      { k: "gangway.chord", l: "Chord SHS size", sub: auto("gchord"), u: "mm", min: 50, max: 250, step: 5, picks: [75, 100, 125, 150], blank: true, show: (p) => p.gangway.type !== "beam" },
      { k: "gangway.chordT", l: "Chord wall", sub: auto("gchordT"), u: "mm", min: 3, max: 12, step: 0.5, blank: true, show: (p) => p.gangway.type !== "beam" },
      { k: "gangway.panel", l: "Panel length", u: "m", min: 0.5, max: 3, step: 0.1 },
      { k: "gangway.dead", l: "Gangway dead load, at least", sub: auto("gdead"), u: "kPa", min: 0.2, max: 3, step: 0.05 },
      { k: "gangway.landingWidth", l: "Landing pontoon width", sub: auto("landing"), u: "m", min: 1.5, max: 8, step: 0.1, blank: true },
      { kind: "select", k: "connections.grade", l: "Joint rods", options: Object.entries(BOLT.grades).map(([k, g]) => [k, g.name]) },
      { k: "connections.rodsPerSide", l: "Rods each side of a joint", u: "", min: 1, max: 6, step: 1 },
      { k: "connections.rodD", l: "Rod size", sub: "blank: the smallest that works", u: "mm", min: 16, max: 36, step: 1, blank: true, picks: [20, 24, 30] },
      { k: "connections.guideGap", l: "Roller clearance to the pile", u: "m", min: 0.01, max: 0.2, step: 0.005, show: (p) => onPiles(p) },
    ] },
    { g: "Piles & moorings", icon: "pile", sum: (p) => `${onPiles(p) ? `${PILE_NAMES[p.piles.type] || p.piles.type} piles at ${p.piles.spacing} m` : `${MOOR_NAMES[p.mooring.type]}${p.mooring.type === "arms" ? "" : ` at ${p.mooring.spacing} m`}`} · ${groundName(p)}`, items: [
      { kind: "seg", k: "mooring.type", l: "Held by", options: [["piles", "Guide piles"], ["chains", "Chains"], ["elastic", "Elastic lines"], ["arms", "Arms to a quay"]] },
      { k: "mooring.spacing", l: "Mooring points along the walkway", sub: auto("mspacing"), u: "m", min: 3, max: 30, step: 0.5, picks: [8, 10, 12, 15], show: (p) => LINE_TYPES.includes(p.mooring.type) },
      { kind: "seg", k: "mooring.anchor", l: "Anchors", options: [["block", "Concrete blocks"], ["screw", "Screw anchors"], ["drag", "Drag anchors"]], show: (p) => p.mooring.type === "chains" || p.mooring.type === "elastic" },
      { k: "mooring.chainD", l: "Chain size", sub: "blank: the smallest that works", u: "mm", min: 16, max: 52, step: 1, blank: true, show: (p) => p.mooring.type === "chains" },
      { k: "mooring.angle", l: "Line angle to the arm in plan", u: "°", min: 20, max: 70, step: 5, show: (p) => p.mooring.type === "chains" || p.mooring.type === "elastic" },
      { k: "mooring.slope", l: "Line slope at LAT", sub: auto("slope"), u: "°", min: 10, max: 60, step: 5, blank: true, show: (p) => p.mooring.type === "elastic" },
      { k: "mooring.tideShare", l: "Share of the stretch the tide may use", sub: `blank: ${ELASTIC.tideShare}`, u: "", min: 0.1, max: 0.8, step: 0.05, blank: true, show: (p) => p.mooring.type === "elastic" },
      { k: "mooring.armHinge", l: "Quay hinge level", sub: auto("armHinge"), u: "m CD", min: -3, max: 12, step: 0.05, blank: true, show: (p) => p.mooring.type === "arms" },
      { k: "mooring.armLength", l: "Arm length", sub: auto("armLength"), u: "m", min: 2, max: 30, step: 0.5, blank: true, show: (p) => p.mooring.type === "arms" },
      { k: "mooring.armPlan", l: "Arm angle in plan", sub: "each arm of a pair, off square to the quay", u: "°", min: 10, max: 45, step: 5, show: (p) => p.mooring.type === "arms" },
      { kind: "seg", k: "piles.type", l: "Pile", options: [["steel", "Steel tube"], ["concrete", "Precast"], ["timber", "Timber"], ["hpile", "H-pile"], ["cfst", "Filled tube"], ["frp", "FRP"]], show: (p) => onPiles(p) },
      { kind: "select", k: "piles.h.section", l: "H-pile section (AS/NZS 3679.1 UC)", options: H_SECTIONS.map((h) => [h.name, h.name]), show: (p) => onPiles(p) && p.piles.type === "hpile" && !p.piles.auto },
      { k: "piles.cfst.d", l: "Tube diameter", u: "mm", min: 219, max: 1200, step: 0.1, show: (p) => onPiles(p) && p.piles.type === "cfst" && !p.piles.auto },
      { k: "piles.cfst.t", l: "Tube wall", u: "mm", min: 6, max: 25, step: 0.1, show: (p) => onPiles(p) && p.piles.type === "cfst" && !p.piles.auto },
      { k: "piles.cfst.fc", l: "Infill f'c", u: "MPa", min: 25, max: 65, step: 5, picks: [32, 40, 50], show: (p) => onPiles(p) && p.piles.type === "cfst" },
      { kind: "select", k: "piles.cfst.grade", l: "Tube steel", options: Object.entries(STEEL.grades).map(([k, g]) => [k, g.name]), show: (p) => onPiles(p) && p.piles.type === "cfst" },
      { k: "piles.frp.d", l: "FRP tube diameter", u: "mm", min: 200, max: 1200, step: 1, show: (p) => onPiles(p) && p.piles.type === "frp" && !p.piles.auto },
      { k: "piles.frp.t", l: "FRP wall", u: "mm", min: 6, max: 40, step: 0.1, show: (p) => onPiles(p) && p.piles.type === "frp" && !p.piles.auto },
      { kind: "toggle", k: "piles.frp.fill", l: "Fill the FRP tube with concrete", bool01: true, show: (p) => onPiles(p) && p.piles.type === "frp" },
      { k: "piles.frp.Ff", l: "Supplier's flexural strength", sub: "characteristic, from the supplier", u: "MPa", min: 150, max: 800, step: 10, show: (p) => onPiles(p) && p.piles.type === "frp" },
      { k: "piles.frp.E", l: "Supplier's modulus", u: "MPa", min: 10000, max: 60000, step: 500, show: (p) => onPiles(p) && p.piles.type === "frp" },
      { k: "piles.spacing", l: "Spacing along the walkway", sub: auto("spacing"), u: "m", min: 3, max: 30, step: 0.5, slider: true, picks: [6, 8, 10, 12, 15], show: (p) => onPiles(p) },
      { kind: "toggle", k: "piles.auto", l: "Choose the lightest pile that works", show: (p) => onPiles(p) },
      { kind: "toggle", k: "piles.autoSpacing", l: "Close the spacing if no standard pile works", show: (p) => onPiles(p) && p.piles.auto },
      { k: "piles.d", l: "Outside diameter", u: "mm", min: 168, max: 2000, step: 0.1, show: (p) => onPiles(p) && p.piles.type === "steel" && !p.piles.auto },
      { k: "piles.t", l: "Wall thickness", u: "mm", min: 4, max: 40, step: 0.1, show: (p) => onPiles(p) && p.piles.type === "steel" && !p.piles.auto },
      { kind: "select", k: "piles.grade", l: "Steel grade", options: Object.entries(STEEL.grades).map(([k, g]) => [k, g.name]), show: (p) => onPiles(p) && p.piles.type === "steel" },
      { kind: "toggle", k: "piles.coating", l: "Coated or sleeved for the full life (no corrosion loss)", show: (p) => onPiles(p) && p.piles.type === "steel", bool01: true },
      { kind: "seg", k: "piles.concrete.shape", l: "Section", options: [["square", "Square"], ["round", "Round / spun"]], show: (p) => onPiles(p) && p.piles.type === "concrete" },
      { k: "piles.concrete.b", l: "Size", u: "mm", min: 250, max: 1200, step: 25, show: (p) => onPiles(p) && p.piles.type === "concrete" && !p.piles.auto },
      { k: "piles.concrete.bars", l: "Bars", u: "", min: 4, max: 32, step: 4, show: (p) => onPiles(p) && p.piles.type === "concrete" && !p.piles.auto },
      { k: "piles.concrete.db", l: "Bar size", u: "mm", min: 12, max: 40, step: 4, show: (p) => onPiles(p) && p.piles.type === "concrete" && !p.piles.auto },
      { k: "piles.concrete.lig", l: "Ties / spiral bar", sub: "0: none", u: "mm", min: 0, max: 16, step: 2, picks: [0, 10, 12], show: (p) => onPiles(p) && p.piles.type === "concrete" },
      { k: "piles.concrete.ligS", l: "Tie / spiral pitch", u: "mm", min: 50, max: 300, step: 25, show: (p) => onPiles(p) && p.piles.type === "concrete" && +p.piles.concrete.lig > 0 },
      { k: "piles.concrete.fc", l: "f'c", u: "MPa", min: 40, max: 80, step: 5, show: (p) => onPiles(p) && p.piles.type === "concrete" },
      { k: "piles.concrete.cover", l: "Cover", u: "mm", min: 30, max: 100, step: 5, show: (p) => onPiles(p) && p.piles.type === "concrete" },
      { k: "piles.timber.D", l: "Diameter", u: "mm", min: 200, max: 700, step: 10, show: (p) => onPiles(p) && p.piles.type === "timber" && !p.piles.auto },
      { kind: "select", k: "piles.timber.grade", l: "Stress grade", options: Object.keys(TIMBER.grades).map((k) => [k, k]), show: (p) => onPiles(p) && p.piles.type === "timber" },
      { k: "piles.timber.phi", l: "Capacity factor φ (AS 1720.1 Table 2.1)", u: "", min: 0.5, max: 0.95, step: 0.05, show: (p) => onPiles(p) && p.piles.type === "timber" },
      { kind: "seg", k: "piles.soil.n", l: "Ground layers", options: [["1", "One"], ["2", "Two"], ["3", "Three"]], num: true },
      ...soilItems("piles.soil", "Top layer", (p) => p.piles.soil, (p) => +p.piles.soil.n > 1),
      ...soilItems("piles.soil.l2", "Second layer", (p) => p.piles.soil.l2 || {}, (p) => +p.piles.soil.n > 2, (p) => +p.piles.soil.n >= 2),
      ...soilItems("piles.soil.l3", "Third layer", (p) => p.piles.soil.l3 || {}, () => false, (p) => +p.piles.soil.n >= 3),
      { k: "piles.arr", l: "Average risk rating (AS 2159 Cl 4.3.2)", u: "ARR", min: 1, max: 5, step: 0.1, show: (p) => onPiles(p) },
      { k: "piles.top", l: "Pile top level", sub: auto("top"), u: "m CD", min: -5, max: 20, step: 0.05, blank: true, show: (p) => onPiles(p) },
      { k: "piles.embed", l: "Embedment", sub: "blank: the shortest that works", u: "m", min: 1, max: 40, step: 0.5, blank: true, show: (p) => onPiles(p) },
    ] },
    { g: "Design basis", icon: "design", sum: (p) => `${p.site.life} y · IL ${p.site.importance}`, items: [
      { k: "site.life", l: "Design life", u: "years", min: 5, max: 100, step: 5, picks: [25, 50] },
      { kind: "seg", k: "site.importance", l: "Importance level (AS/NZS 1170.0)", options: [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]], num: true },
      { kind: "seg", k: "site.basis", l: "Wind return period", options: [["1170", "AS/NZS 1170.0 Table F2"], ["as3962", "AS 3962 (1 in 50 y)"]] },
      { kind: "seg", k: "design.freeboardSet", l: "Freeboard limits", options: [["as3962", "AS 3962"], ["tmr", "AS 3962 + Qld TMR 375–500 mm"]] },
      { kind: "toggle", k: "design.chine", l: "Opposite chine must stay submerged (Cl 4.13.2.1)" },
      { k: "design.tiltLimit", l: "Tilt limit under the stability load", sub: "blank: none", u: "°", min: 1, max: 20, step: 0.5, blank: true },
      { k: "vessel.disp", l: "Boat displacement", sub: auto("disp"), u: "t", min: 0.5, max: 500, step: 0.1, blank: true },
      { k: "fender.k", l: "Fender / rubbing strip stiffness", u: "kN/m", min: 50, max: 5000, step: 10 },
      { k: "piles.guideAbove", l: "Guide roller above the deck", u: "m", min: -0.5, max: 1.5, step: 0.05 },
      { kind: "select", k: "design.category", l: "Structure category (AS 4997 Table 5.1)", options: Object.entries(DESIGN_LIFE).filter(([k]) => k !== "src" && k !== "check").map(([k, c]) => [k, `${c.name} · ${c.life} y`]) },
      { k: "design.pileDeflection", l: "Pile deflection limit at the guide (SLS)", sub: "project criterion", u: "m", min: 0.02, max: 0.5, step: 0.01 },
      { kind: "toggle", k: "seismic.on", l: "Earthquake on the piles (AS 1170.4)" },
      { k: "seismic.Z", l: "Hazard factor Z", sub: "AS 1170.4 Table 3.2 / Figure 3.2", u: "", min: 0.03, max: 0.3, step: 0.01, picks: [0.05, 0.08, 0.1, 0.12], show: (p) => p.seismic.on },
      { kind: "seg", k: "seismic.site", l: "Site sub-soil class", options: Object.keys(SPECTRUM).filter((k) => k.length === 2).map((k) => [k, k]), show: (p) => p.seismic.on },
    ] },
  ];
}

function renderInputs() {
  const p = state.project, host = $("#inputs");
  const openNow = new Set($$("details.group[open]", host).map((d) => d.dataset.g));
  const first = !host.dataset.kind || host.dataset.kind !== p.type;
  host.dataset.kind = p.type;
  const kinds = `<div class="kinds" role="group" aria-label="Kind of pontoon">${KINDS.map(([k, n, svg]) =>
    `<button type="button" class="kind" data-kind="${k}" aria-pressed="${p.type === k}"><svg viewBox="0 0 54 28">${svg}</svg>${n}</button>`).join("")}</div>`;
  host.innerHTML = kinds + spec(p).map((G) => {
    const open = first ? G.open : openNow.has(G.g);
    return `<details class="group" data-g="${G.g}" ${open ? "open" : ""}><summary>${icon(G.icon)}${G.g}<span class="sum">${esc(G.sum ? G.sum(p) : "")}</span></summary><div class="group-body">${G.items.map((it) => item(it, p)).join("")}</div></details>`;
  }).join("") + `<p class="note" style="margin:10px 4px">Blank boxes are worked out for you from AS 3962. Type a value to fix it.</p>`;
}

function item(it, p) {
  if (it.show && !it.show(p)) return "";
  const sub = typeof it.sub === "function" ? it.sub(p) : it.sub;
  const lab = `<span class="lab">${esc(it.l || "")}${sub || typeof it.sub === "function" ? `<small data-sub="${it.k}">${esc(sub || "")}</small>` : ""}</span>`;
  const kind = it.kind || "num";
  if (kind === "num") {
    const v = get(p, it.k), val = v === null || v === undefined ? "" : v;
    return `<div class="f">${lab}<span class="num"><input type="number" inputmode="decimal" data-k="${it.k}" value="${val}" step="${it.step ?? "any"}" ${it.min !== undefined ? `min="${it.min}"` : ""} ${it.max !== undefined ? `max="${it.max}"` : ""} ${it.blank ? 'placeholder="auto"' : ""}><span class="unit">${esc(it.u || "")}</span></span>${it.slider ? `<input type="range" data-k="${it.k}" min="${it.min}" max="${it.max}" step="${it.step}" value="${val}" aria-label="${esc(it.l)}">` : ""}${it.picks ? `<div class="picks" style="grid-column:1/-1">${it.picks.map((v2) => `<button type="button" data-pick="${it.k}" data-v="${v2}">${v2}</button>`).join("")}</div>` : ""}</div>`;
  }
  if (kind === "path") return pathEditor(p);
  if (kind === "toggle") return `<label class="toggle"><span>${esc(it.l)}</span><input type="checkbox" data-k="${it.k}" ${it.bool01 ? "data-bool01" : ""} ${get(p, it.k) ? "checked" : ""}></label>`;
  if (kind === "select") {
    const v = String(get(p, it.k));
    return `<div class="f wide">${lab}<select data-k="${it.k}">${it.options.map(([o, n]) => `<option value="${o}" ${String(o) === v ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>`;
  }
  if (kind === "seg") {
    const v = String(get(p, it.k));
    return `<div class="f wide">${lab}<div class="seg" role="group">${it.options.map(([o, n]) => `<button type="button" data-seg="${it.k}" data-v="${o}" ${it.num ? "data-num" : ""} aria-pressed="${String(o) === v}">${esc(n)}</button>`).join("")}</div></div>`;
  }
  return "";
}

function onInput(ev) {
  const el = ev.target, p = state.project;
  if (!el.dataset.k) return;
  let v;
  if (el.type === "checkbox") v = el.dataset.bool01 !== undefined ? (el.checked ? 1 : 0) : el.checked;
  else if (el.tagName === "SELECT") v = el.value;
  else v = el.value === "" ? null : +el.value;
  set(p, el.dataset.k, v);
  if (el.type === "range") { const n = el.parentElement.querySelector(`input[type=number][data-k="${el.dataset.k}"]`); if (n) n.value = el.value; }
  if (el.type === "number") { const r = el.parentElement.parentElement.querySelector(`input[type=range][data-k="${el.dataset.k}"]`); if (r && el.value !== "") r.value = el.value; }
  changed(el.type === "checkbox" || el.tagName === "SELECT");
}
function onClick(ev) {
  const svg = ev.target.closest("svg[data-path]");
  if (svg) { onPathClick(ev, svg); return; }
  const b = ev.target.closest("button");
  if (!b) return;
  const p = state.project;
  if (b.dataset.pathUndo !== undefined) { const pts = (p.layout.path || DEFAULT_PATH).slice(0, -1); p.layout.path = pts.length >= 2 ? pts : null; changed(true); return; }
  if (b.dataset.pathReset !== undefined) { p.layout.path = [[0, 0], [60, 0]]; changed(true); return; }
  if (b.dataset.kind && b.dataset.kind !== p.type) { switchKind(b.dataset.kind); return; }
  if (b.dataset.pick) { set(p, b.dataset.pick, +b.dataset.v); changed(true); return; }
  if (b.dataset.seg) { set(p, b.dataset.seg, b.dataset.num !== undefined ? +b.dataset.v : b.dataset.v); changed(true); }
}
function switchKind(kind) {
  const p = state.project;
  state.project = complete({ ...p, type: kind, section: sectionDefaults(kind), finger: fingerDefaults(kind), layout: { ...p.layout, walkwayWidth: null, fingerWidth: null } });
  changed(true);
}

// ------------------------------------------------------------------ calculating

let worker = null, busyId = 0;
function newWorker() {
  if (worker) worker.terminate();
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = onWorker;
  worker.onerror = (e) => { setBusy(false); toast("Calculation failed: " + (e.message || "error"), true); };
}
function run(kind) {
  newWorker();
  busyId++;
  worker.postMessage({ id: busyId, kind, project: JSON.parse(JSON.stringify(state.project)) });
}
let calcTimer;
function changed(structural) {
  if (structural) renderInputs(); else refreshSums();
  clearTimeout(calcTimer);
  calcTimer = setTimeout(() => { run("analyse"); setBusy(true, "Calculating…"); }, structural ? 30 : 250);
  scheduleSave();
}
function refreshSums() {
  for (const d of $$("details.group", $("#inputs"))) {
    const G = spec(state.project).find((x) => x.g === d.dataset.g);
    if (G?.sum) d.querySelector(".sum").textContent = G.sum(state.project);
  }
}
function refreshAutos() {
  for (const it of spec(state.project).flatMap((G) => G.items)) {
    if (typeof it.sub !== "function") continue;
    const small = $(`small[data-sub="${it.k}"]`);
    if (small) small.textContent = it.sub(state.project);
  }
}
function setBusy(on, text) {
  $("#busy").classList.toggle("hidden", !on);
  if (text) $("#busyText").textContent = text;
}
function onWorker(ev) {
  const m = ev.data;
  if (m.id !== busyId) return;
  if (m.kind === "done") { state.result = m.result; state.ms = m.ms; setBusy(false); refreshAutos(); renderAll(); }
  else if (m.kind === "check") { state.verify.rows[m.i] = m.res; renderPanel(); }
  else if (m.kind === "verified") { state.verify.done = true; setBusy(false); renderPanel(); }
  else if (m.kind === "error") { setBusy(false); console.error(m.stack); toast("Calculation error: " + m.message, true); }
}

// ------------------------------------------------------------------ the answer

let view3d = null;
async function ensure3D() {
  if (view3d) return view3d;
  try {
    const { View3D } = await import("./view3d.js");
    view3d = new View3D($("#view"));
  } catch (e) {
    console.error(e);
    state.view = "section";
    toast("3D is not available on this device; showing the section.");
  }
  return view3d;
}

async function renderView() {
  const r = state.result, host = $("#view");
  $("#viewMsg").classList.toggle("hidden", !!r);
  $$(".vbtn[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
  $$(".vbtn[data-level]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.level === state.level)));
  $("#levelBtns").classList.toggle("hidden", state.view !== "layout");
  if (!r) return;
  $("svg.section", host)?.remove();
  const flat = state.view === "section" || state.view === "pile";
  if (flat) {
    if (view3d) view3d.renderer.domElement.classList.add("hidden");
    const w = host.clientWidth || 900, h = host.clientHeight || 480;
    host.insertAdjacentHTML("afterbegin", state.view === "section" ? heelSVG(r, state.heelWhich || (r.layout.fingers ? "finger" : "walkway"), { width: w, height: h }) : mooringSVG(r, { width: w, height: h }));
  } else {
    const v = await ensure3D();
    if (!v) return renderView();
    v.renderer.domElement.classList.remove("hidden");
    if (state.view === "modes") v.showMode(r, state.mode); else v.showLayout(r, state.level);
  }
  renderVerdict();
  renderLegend();
}

function mooringSVG(r, size) {
  const t = r.piles.type;
  return t === "chains" ? chainSVG(r, size) : t === "elastic" || t === "arms" ? lineSVG(r, size) : pileSVG(r, size);
}
function moorDesc(P) {
  if (P.type === "chains") return `${P.total} mooring points, ${2 * P.total} chains`;
  if (P.type === "elastic") return `${P.total} mooring points, ${2 * P.total} elastic lines`;
  if (P.type === "arms") return `${2 * P.total} arms to the quay`;
  return `${P.total} piles`;
}

function renderVerdict() {
  const r = state.result, w = r.worst;
  const fails = r.checks.filter((c) => !c.pass);
  const big = w ? (Number.isFinite(w.ratio) ? fx(w.ratio, 2) : "✕") : "–";
  $("#ovVerdict").innerHTML = `<div class="glass verdict ${r.pass ? "pass" : "fail"}">
    <div class="fos">${big}</div>
    <div class="lines"><b>${r.pass ? "Every check passes" : `${fails.length} check${fails.length > 1 ? "s" : ""} not met`}</b><br>
    highest ratio: ${esc(w?.group || "")} · ${esc(w?.name || "")}<br><span class="${r.pass ? "state-good" : "state-critical"}">${esc(r.kindName)} · ${r.checks.length} checks</span></div></div>`;
  const pill = $("#fpill");
  pill.className = `fpill ${r.pass ? "pass" : "fail"}${pill.classList.contains("on") ? " on" : ""}`;
  pill.innerHTML = `<b>${big}</b><span>${esc(w?.name || "")}</span><span>${r.pass ? "✓" : "✕"}</span>`;
}

(() => {
  const pill = $("#fpill"), view = $("#view");
  if (!pill || !view || !("IntersectionObserver" in window)) return;
  new IntersectionObserver(([e]) => pill.classList.toggle("on", !e.isIntersecting), { threshold: 0.15 }).observe(view);
  pill.addEventListener("click", () => view.scrollIntoView({ behavior: "smooth", block: "start" }));
})();

function renderLegend() {
  const r = state.result, sw = (c, t) => `<span><i style="background:${c}"></i>${esc(t)}</span>`;
  let html = "";
  if (state.view === "layout") html = sw("#c9c6bd", r.kindName) + sw("#5b6470", moorDesc(r.piles)) + sw("#f7f7f5", `${r.layout.berths} ${r.layout.ports ? "jet skis" : "boats"}`) + sw("rgba(42,120,214,.6)", `water at ${state.level} ${fx(r.levels[state.level], 2)} m CD`);
  else if (state.view === "modes") {
    const md = state.mode === "roll" ? { name: "Roll", T: r.dyn.roll } : r.dyn.flex[state.mode];
    html = `<span><b>${esc(md.name)}</b> · natural period ${fx(md.T, md.T < 1 ? 3 : 2)} s · shape exaggerated</span>`;
  } else if (state.view === "section") html = `<span>Show</span>` + (r.layout.fingers ? ["walkway", "finger"] : ["walkway"]).map((k) => `<button type="button" class="linkish" data-heel="${k}">${k === "walkway" ? "walkway" : "finger"}</button>`).join(" ");
  else html = r.piles.type === "chains" ? sw("#5b6470", "chain at the design pull") + sw("#9aa3ad", "at a quarter of it") : r.piles.type === "elastic" ? sw("#eb6834", "elastic line at each water level") : r.piles.type === "arms" ? sw("#eb6834", "arm at each water level") : sw("#eb6834", "bending moment") + sw("#1baf7a", "deflection");
  $("#legend").innerHTML = html;
}

function renderSummary() {
  const r = state.result, L = r.layout, P = r.piles;
  const tile = (k, v, s, ok) => `<div class="case" ${ok === false ? 'style="border-color:var(--critical)"' : ""}><span class="cn">${esc(k)}</span><span class="cf"><b>${v}</b></span><span class="ct">${s}</span></div>`;
  const gr = (g) => r.checks.filter((c) => c.group === g || (g === "Floating" && (c.group === r.floats.walkway.name || c.group === "Finger")));
  const ok = (g) => gr(g).every((c) => c.pass);
  $("#summary").innerHTML = [
    tile("Walkway", `${fx(L.walkW, 1)} × ${fx(L.totalWalk, 0)} m`, `${L.shape === "custom" ? `${L.runs.length} runs · ` : L.shape === "U" ? "U: 2 arms + head · " : L.arms > 1 ? `${L.arms} arms + spine · ` : L.spine ? "arm + walkway · " : L.head ? "arm + T-head · " : ""}${L.totalModules} modules · freeboard ${mm(r.floats.walkway.freeboardDL)}`, gr(r.floats.walkway.name).every((c) => c.pass)),
    L.fingers
      ? tile(L.ports ? "Ports" : "Fingers", `${fx(L.fingerW, 1)} × ${fx(L.fingerL, 1)} m`, `${L.totalFingers} ${L.ports ? "jet ski ports" : "fingers"} · freeboard ${mm(r.floats.finger.freeboardDL)}`, gr("Finger").every((c) => c.pass))
      : tile("Berths", `${L.berths} alongside`, `${fx(L.berthLen, 1)} m each along the walkway · ${esc(USES[L.use]?.name || L.use)}`, true),
    P.type === "chains"
      ? tile("Moorings", `${2 * P.total} × Ø${P.d} chain`, `${fx(P.chainLen, 1)} m each · ${P.block.kind === "block" ? `${fx(P.block.side, 1)} m anchor blocks` : `${P.block.kind} anchors`}`, ok("Moorings"))
      : P.type === "elastic"
      ? tile("Moorings", `${2 * P.total} elastic lines`, `${P.count} × ${fx(P.F, 0)} kN units · ${fx(P.Le, 1)} m elastic · ${P.block.kind === "block" ? `${fx(P.block.side, 1)} m blocks` : `${P.block.kind} anchors`}`, ok("Moorings"))
      : P.type === "arms"
      ? tile("Moorings", `${2 * P.total} × CHS ${fx(P.d, 1)} arms`, `${fx(P.La, 1)} m long, hinged at ${fx(P.hinge, 2)} m CD on the quay`, ok("Moorings"))
      : tile("Piles", `${P.total} × ${esc(P.ps.desc.split(" ").slice(0, 4).join(" "))}`, `toe ${fx(P.toe, 1)} m CD · embedded ${fx(P.Lreq, 1)} m`, ok("Piles")),
    tile("Gangway", `${fx(r.gangway.length, 1)} m ${r.gangwayDesign.type === "beam" ? "beam" : "truss"}`, `1 : ${fx(1 / r.gangway.slope, 1)} at CD · ${fx(L.gangwayW, 1)} m clear · landing ${fx(r.gangwayDesign.landing.B, 1)} m`, ok("Gangway")),
  ].join("");
}

const TABS = [["checks", "Checks"], ["options", "Compare options"], ["loads", "Loads"], ["piles", "Piles & moorings"], ["details", "Details"], ["motion", "Motion"], ["layout", "Layout & quantities"], ["drawings", "Drawings"], ["verify", "Verification"], ["basis", "Design basis"]];
function renderTabs() {
  $("#dtabs").innerHTML = TABS.map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${k === state.tab}">${n}</button>`).join("");
}
function renderPanel() {
  const P = $("#dpanel"), t = state.tab;
  if (!state.result && t !== "verify") { P.innerHTML = ""; return; }
  P.innerHTML = { options: optionsPanel, checks: checksPanel, loads: loadsPanel, piles: pilesPanel, details: detailsPanel, motion: motionPanel, layout: layoutPanel, drawings: drawingsPanel, verify: verifyPanel, basis: basisPanel }[t]();
}
function renderAll() { renderView(); renderSummary(); renderTabs(); renderPanel(); }

const ratioColour = (c) => (c.pass ? (c.ratio > 0.9 ? "var(--warning)" : "var(--good)") : "var(--critical)");
function checksPanel() {
  const r = state.result, groups = [...new Set(r.checks.map((c) => c.group))];
  const advice = r.advice.length ? `<div class="stack">${r.advice.map((a) => `<div class="note-box"><b>${esc(a.src)}.</b> ${esc(a.text)}</div>`).join("")}</div>` : "";
  return advice + groups.map((g) => `<h3 class="ghead">${esc(g)}</h3>` + r.checks.filter((c) => c.group === g).map((c) => {
    const open = state.open.has(c.key), pct = c.ratio === null ? 0 : Math.max(3, Math.min(100, (c.ratio / 1.5) * 100));
    const val = c.ratio === null ? `${fx(c.value, 3)} ${esc(c.unit)}` : `${fx(c.value, 3)} ${esc(c.unit)} ${c.sense === "min" ? "≥" : "≤"} ${fx(c.limit, 3)}`;
    return `<div class="chk ${c.pass ? "" : "bad"}"><button type="button" class="chk-head" data-chk="${esc(c.key)}" aria-expanded="${open}">
      <span class="chk-n">${esc(c.name)}<small>${esc(c.src)}</small></span><span class="chk-v tabular">${val}</span>
      <span class="chk-r">${c.ratio === null ? `<span class="pill">info</span>` : `<span class="bar slim"><span class="bar-fill" style="width:${pct}%;background:${ratioColour(c)}"></span><span class="bar-plan" style="left:${100 / 1.5}%"></span></span><b class="tabular">${Number.isFinite(c.ratio) ? fx(c.ratio, 2) : "✕"}</b>`}</span>
      <span class="pill ${c.pass ? "good" : "bad"}">${c.pass ? "✓" : "✕"}</span></button>
      ${open && c.working.length ? `<ol class="working">${c.working.map((w) => `<li>${esc(w)}</li>`).join("")}</ol>` : ""}${open && c.note ? `<div class="note">${esc(c.note)}</div>` : ""}</div>`;
  }).join("")).join("");
}

// ------------------------------------------------------------------ options side by side

let cworker = null, cId = 0;
const projectKey = () => JSON.stringify({ ...state.project, name: "" });
function runCompare() {
  if (cworker) cworker.terminate();
  cworker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  const id = ++cId;
  state.compare = { rows: [], done: false, key: projectKey(), n: 16 };
  cworker.onmessage = (ev) => {
    const m = ev.data;
    if (m.id !== id) return;
    if (m.kind === "opt") state.compare.rows.push(m.row);
    else if (m.kind === "compared") { state.compare.done = true; cworker.terminate(); cworker = null; }
    else if (m.kind === "error") { state.compare.done = true; toast("Comparison failed: " + m.message, true); }
    if (state.tab === "options") renderPanel();
  };
  cworker.postMessage({ id, kind: "compare", project: JSON.parse(JSON.stringify(state.project)) });
  renderPanel();
}
function useOption(key) {
  const [type, m] = key.split(":"), p = state.project;
  const next = type === p.type ? { ...p } : { ...p, type, section: sectionDefaults(type), finger: fingerDefaults(type), layout: { ...p.layout, walkwayWidth: null, fingerWidth: null } };
  next.mooring = { ...p.mooring, type: LINE_TYPES.includes(m) ? m : "piles" };
  if (!LINE_TYPES.includes(m)) next.piles = { ...p.piles, type: m, auto: m === p.piles.type ? p.piles.auto : true };
  state.project = complete(next);
  state.tab = "checks";
  changed(true);
  toast("Switched to " + (KIND_NAMES[type] || type) + (LINE_TYPES.includes(m) ? ` on ${MOOR_NAMES[m]}` : ` on ${PILE_NAMES[m] || m} piles`) + ".");
}

function optionsPanel() {
  const C = state.compare;
  const intro = `<p class="note">The same boats, site and layout designed as every kind of pontoon on every kind of mooring. Each option gets its own widths, cube build-up and lightest pile, so the comparison is like for like. It takes a few seconds.</p>`;
  if (!C) return intro + `<button type="button" class="btn btn-primary btn-sm mt-sm" data-compare>Compare all options</button>`;
  const stale = C.key !== projectKey();
  const rows = C.rows.slice();
  const ok = rows.filter((x) => x.s && x.s.pass);
  // lightest passing option overall (pontoon in air + mooring steel / concrete), as a pointer, not a cost
  const best = ok.length ? ok.reduce((a, b) => (b.s.pontoonT + b.s.moor.massT < a.s.pontoonT + a.s.moor.massT ? b : a)) : null;
  const tr = (x) => {
    if (x.error) return `<tr><td>${esc(x.label)}</td><td colspan="8" class="state-critical">${esc(x.error)}</td></tr>`;
    const s = x.s, w = s.worst;
    const cube = x.type === "modular" && s.auto.layers ? ` · ${s.auto.layers === 2 ? "2 layers" : "1 layer"}${s.auto.ballast ? ` + ${fx(s.auto.ballast, 1)} kPa` : ""}` : "";
    return `<tr class="${x.current ? "best" : ""}">
      <td><b>${esc(x.label)}</b>${x.current ? ` <span class="pill">current</span>` : ""}${best && x.key === best.key ? ` <span class="pill good">lightest that passes</span>` : ""}</td>
      <td>${s.pass ? `<span class="pill good">✓ passes</span>` : `<span class="pill bad">✕ ${s.fails}</span><br><small class="muted">${esc(s.failNames.join("; "))}</small>`}</td>
      <td class="num">${w ? (Number.isFinite(w.ratio) ? fx(w.ratio, 2) : "✕") : "–"}<br><small class="muted">${esc(w ? w.name : "")}</small></td>
      <td class="num">${fx(s.walkW, 1)} / ${fx(s.fingerW, 1)} m<br><small class="muted">freeboard ${mm(s.freeboard)}${esc(cube)}</small></td>
      <td class="num">${fx(s.pontoonT, 0)} t${s.concrete ? `<br><small class="muted">${fx(s.concrete, 0)} m³ concrete</small>` : ""}</td>
      <td>${esc(s.moor.desc)}<br><small class="muted">${fx(s.moor.length, 0)} m in all${s.moor.spacingClosed ? ` · at ${fx(s.moor.spacing, 0)} m` : ""}</small></td>
      <td class="num">${s.moor.steelT ? `${fx(s.moor.steelT, 1)} t steel` : ""}${s.moor.concreteM3 ? `${s.moor.steelT ? "<br>" : ""}${fx(s.moor.concreteM3, 1)} m³ concrete` : ""}${s.moor.timberT ? `${fx(s.moor.timberT, 1)} t timber` : ""}${s.moor.frpT ? `${fx(s.moor.frpT, 1)} t FRP` : ""}</td>
      <td class="num">${fx(s.sway, 1)} s</td>
      <td>${x.current ? "" : `<button type="button" class="btn btn-ghost btn-sm" data-use="${esc(x.key)}">Use</button>`}</td></tr>`;
  };
  return intro + `<div class="row mt-sm" style="gap:10px;align-items:center"><button type="button" class="btn ${stale ? "btn-primary" : "btn-ghost"} btn-sm" data-compare>${stale ? "Inputs changed: compare again" : "Compare again"}</button>
      <span class="note">${C.done ? `${ok.length} of ${rows.length} options pass every check` : `Designing option ${rows.length + 1} of ${C.n}…`}</span></div>
    <div class="table-scroll mt-sm"><table class="tight"><thead><tr><th>Option</th><th>Result</th><th class="num">Highest ratio</th><th class="num">Walkway / finger</th><th class="num">Pontoons</th><th>Moorings</th><th class="num">Mooring material</th><th class="num">Arm sway</th><th></th></tr></thead>
    <tbody>${rows.map(tr).join("")}</tbody></table></div>
    <p class="note mt-sm">"Lightest that passes" weighs the pontoons and the mooring material (steel, concrete, timber, FRP); it is a pointer, not a cost estimate. Attenuators are for exposed sites: compare them on the wave they let through (Checks tab) as well as on weight.</p>`;
}

function loadsPanel() {
  const r = state.result, w = r.wind, v = r.vessel;
  const rows = r.loads.map((L) => `<tr><td>${esc(L.combo.name)}<br><small class="muted">${esc(L.combo.src)}</small></td><td class="num">${fx(L.level, 2)}</td>
    ${["Y", "X"].map((d) => `<td class="num">${fx(L.dirs[d].wind, 1)}</td><td class="num">${fx(L.dirs[d].current, 1)}</td><td class="num">${fx(L.dirs[d].wave, 1)}</td><td class="num"><b>${fx(L.dirs[d].total, 1)}</b></td>`).join("")}
    <td class="num"><b>${fx(Math.max(L.dirs.X.total, L.dirs.Y.total) / r.piles.n, 1)}</b></td></tr>`);
  const all = [...r.loads, ...r.sls];
  const rowsHtml = all.map((L) => rows[r.loads.indexOf(L)] ?? `<tr><td>${esc(L.combo.name)}<br><small class="muted">${esc(L.combo.src)}</small></td><td class="num">${fx(L.level, 2)}</td>${["Y", "X"].map((d) => `<td class="num">${fx(L.dirs[d].wind, 1)}</td><td class="num">${fx(L.dirs[d].current, 1)}</td><td class="num">${fx(L.dirs[d].wave, 1)}</td><td class="num"><b>${fx(L.dirs[d].total, 1)}</b></td>`).join("")}<td class="num"><b>${fx(Math.max(L.dirs.X.total, L.dirs.Y.total) / r.piles.n, 1)}</b></td></tr>`).join("");
  const eq = r.seismic, eqc = r.piles.results?.find((c) => c.seismic);
  return `<div class="kpis">
      <div class="kpi"><div class="k">Wind</div><div class="v">${fx(w.V, 1)} m/s</div><div class="s">VR ${fx(w.VR, 1)} (R = ${w.R} y, region ${esc(r.project.site.region)}) × Mz,cat ${fx(w.Mz, 2)} · q = 0.0006V² = ${fx(w.q, 3)} kPa</div></div>
      <div class="kpi"><div class="k">Current</div><div class="v">${fx(r.loads[0].Vc, 2)} m/s</div><div class="s">p = ½ρv² = ${fx(r.loads[0].pc, 3)} kPa per unit CD</div></div>
      <div class="kpi"><div class="k">Design wave</div><div class="v">H1 ${fx(r.struct.walkway.H1, 2)} m</div><div class="s">1.67 Hs · λ ${fx(r.struct.walkway.lam, 1)} m · Froude–Krylov ${fx(r.loads[0].parts.fk, 2)} kN/m (min 2 kN/m)</div></div>
      <div class="kpi"><div class="k">Berthing</div><div class="v">${fx(r.berth.E, 2)} kJ</div><div class="s">½ M V² Cm: ${fx(v.disp, 1)} t at ${r.berth.V} m/s, Cm ${fx(r.berth.Cm, 2)}</div></div>
    </div>
    <div class="table-scroll mt-sm"><table class="tight"><thead><tr><th rowspan="2">Combination (factored)</th><th rowspan="2" class="num">Level m CD</th><th colspan="4">Across the arm (kN, boats head-on)</th><th colspan="4">Along the arm (kN, boats beam-on)</th><th rowspan="2" class="num">Per pile kN</th></tr>
    <tr><th class="num">wind</th><th class="num">current</th><th class="num">wave</th><th class="num">total</th><th class="num">wind</th><th class="num">current</th><th class="num">wave</th><th class="num">total</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
    ${eq && eqc ? `<div class="kpis mt-sm"><div class="kpi"><div class="k">Earthquake (AS 1170.4)</div><div class="v">${fx(eqc.eInfo.Hpile, 1)} kN per pile</div><div class="s">1/${eq.P} y, kp ${fx(eq.kp, 2)}, Z ${eq.Z} → kpZ ${fx(eq.kpZ, 3)}; site ${eq.site}; sway T ${fx(eqc.eInfo.T, 2)} s, Cd ${fx(eqc.eInfo.Cd, 4)} on ${fx(eq.mass, 0)} t</div></div>
      <div class="kpi"><div class="k">SLS wind</div><div class="v">${fx(r.slsWind.V, 1)} m/s</div><div class="s">1/${r.slsWind.R} y, q = ${fx(r.slsWind.q, 3)} kPa (AS 4997 Cl 4.3)</div></div></div>` : ""}
    <p class="note mt-sm">Wind, current and wave columns are unfactored; totals apply the AS 3962 Cl 4.2 factors. Boats beam-on: the windward boat takes full load and each one behind it 20 % (AS 3962 Cl 4.8.3.3); the same shelter is applied to current, an assumption. Vessel areas from AS 3962 Table 4.4 (${fx(v.windHead, 1)} m² head-on, ${fx(v.windBeam, 1)} m² beam-on); drag coefficients Tables 4.3 and 4.5. The arm is taken as rigid, so the piles share the load equally.</p>`;
}

function mooringPanel() {
  const r = state.result, M = r.piles;
  const rows = M.rows.map((c) => `<tr class="${c === M.gov ? "best" : ""}"><td>${esc(c.combo.name)}</td><td class="num">${fx(c.level, 2)}</td><td class="num">${fx(c.h, 2)}</td><td class="num">${fx(c.Hy, 1)}</td><td class="num">${fx(c.Hx, 1)}</td><td class="num">${fx(c.H, 1)}</td><td class="num">${fx(c.s, 1)}</td><td class="num">${fx(c.x, 1)}</td><td class="num"><b>${fx(c.T, 1)}</b></td></tr>`).join("");
  return `<div class="kpis">
      <div class="kpi"><div class="k">Chain</div><div class="v">Ø${M.d} mm studless R3</div><div class="s">Ø${fx(M.dEnd, 1)} mm at end of life · MBL ${fx(M.mbl, 0)} kN · ${fx(M.w, 3)} kN/m submerged</div></div>
      <div class="kpi"><div class="k">Each chain</div><div class="v">${fx(M.chainLen, 1)} m</div><div class="s">anchor ${fx(M.radius, 1)} m from the fairlead in plan · ${fx((M.angle * 180) / Math.PI, 0)}° to the arm</div></div>
      <div class="kpi"><div class="k">Anchor blocks</div><div class="v">${fx(M.block.side, 1)} m cube</div><div class="s">submerged weight ≥ ${fx(M.block.Wsub, 1)} kN, μ ${M.block.mu}</div></div>
      <div class="kpi"><div class="k">Number</div><div class="v">${M.total} points</div><div class="s">${2 * M.total} chains, at ${fx(+r.project.mooring.spacing, 1)} m</div></div>
    </div>
    <div class="table-scroll mt-sm"><table class="tight"><thead><tr><th>Case</th><th class="num">Level</th><th class="num">h m</th><th class="num">Hy kN</th><th class="num">Hx kN</th><th class="num">H chain kN</th><th class="num">s m</th><th class="num">x m</th><th class="num">T kN</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note mt-sm">h is the fairlead (under the pontoon) above the seabed. One chain of each crossed pair takes the load: H = max(Hy/sin α, Hx/cos α). Catenary to the touch-down point: s = √(h² + 2hH/w), x = (H/w) asinh(sw/H), T = H + wh. Open the Pile view above for the chain profile.</p>`;
}

function linesPanel() {
  const r = state.result, M = r.piles;
  const kpi = (k, v, s) => `<div class="kpi"><div class="k">${esc(k)}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const chk = r.checks.filter((c) => c.group === "Moorings");
  const list = `<div class="table-scroll mt-sm"><table class="tight"><thead><tr><th>Check</th><th class="num">Value</th><th class="num">Limit</th><th class="num">Ratio</th><th>Source</th></tr></thead><tbody>${chk.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">${fx(c.value, 2)}</td><td class="num">${fx(c.limit, 2)}</td><td class="num"><span class="pill ${c.pass ? "good" : "bad"}">${Number.isFinite(c.ratio) ? fx(c.ratio, 2) : "✕"}</span></td><td><small class="muted">${esc(c.src)}</small></td></tr>`).join("")}</tbody></table></div>`;
  if (M.type === "arms") return `<div class="kpis">
      ${kpi("Arms", `CHS ${fx(M.d, 1)} × ${fx(M.t, 1)}`, `C350L0 hot-dip galvanised, ${fx(M.La, 1)} m between pins · two per point at ${fx((M.psi * 180) / Math.PI, 0)}° in plan`)}
      ${kpi("Quay hinge", `${fx(M.hinge, 2)} m CD`, `arms ${fx((M.th * 180) / Math.PI, 1)}° at the extreme levels (≤ ${ARMS.maxAngle}°) · pins Ø${M.pin?.d} A4-70`)}
      ${kpi("Design force", `${fx(M.gov?.N, 1)} kN`, `per arm · ${esc(M.gov?.combo?.name || "")}`)}
      ${kpi("Number", `${M.total} points`, `${2 * M.total} arms; the pontoon stays ${fx(M.plan, 1)} m off the quay`)}
    </div>${list}<p class="note mt-sm">Arms hold the pontoon off the quay at a fixed distance and let it rise and fall with the tide on pins at both ends. The pair at each point carries the across-arm load in axial force (H/(2 cos ψ cos θ)) and the along-arm load by its plan angle; self-weight bending is added to each arm. The pontoon moves towards the quay by La(1 − cos θ) at the extreme levels, which the gangway runway allows for.</p>`;
  return `<div class="kpis">
      ${kpi("Elastic line", `${M.count} × ${fx(M.F, 0)} kN`, `rated ${fx(M.Fr, 0)} kN in parallel · ${fx(M.Le, 1)} m of elastic · stiffness ${fx(M.k, 1)} kN/m`)}
      ${kpi("Geometry", `${fx((M.slope * 180) / Math.PI, 0)}° slope`, `anchor ${fx(M.radius, 1)} m from the fairlead · ${fx((M.angle * 180) / Math.PI, 0)}° to the arm in plan · tide stretches it ${fx(M.tide, 2)} m`)}
      ${kpi("Anchors", esc(M.block.kind === "screw" ? "Screw anchors" : M.block.kind === "drag" ? "Drag anchors" : `${fx(M.block.side, 1)} m concrete blocks`), `riser chain Ø${M.chainD} · ${M.shackle?.wll || ""} t shackles`)}
      ${kpi("Number", `${M.total} points`, `${2 * M.total} lines at ${fx(M.spacing, 1)} m`)}
    </div>${list}<p class="note mt-sm">Each pair of lines is solved for the offset at which the windward line's pull, less the leeward line's, balances the load (bisection on the line geometry). The lines are checked against their rated load (ULS), the sway at SLS, the riser chain and shackles, the pontoon's reserve buoyancy with the lines' vertical pull at the maximum level, and the anchor. Line ratings and stiffness come from the supplier: confirm before issue.</p>`;
}

function detailsPanel() {
  const r = state.result, C = r.connections, G = r.guides, W = r.gangwayDesign;
  const kpi = (k, v, s) => `<div class="kpi"><div class="k">${esc(k)}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const ratio = (u) => `<span class="pill ${u <= 1 ? "good" : "bad"}">${fx(u, 2)}</span>`;
  const table = (head, rows) => `<div class="table-scroll mt-sm"><table class="tight"><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  const tr = (cells) => `<tr>${cells.map((c, i) => `<td${i ? ' class="num"' : ""}>${c}</td>`).join("")}</tr>`;
  const M = r.mooring?.fittings, F = r.frames;
  let html = `<h3 class="ghead">Joints</h3><div class="kpis">
      ${kpi("Walkway module joints", `${2 * C.joint.perSide} × M${C.joint.rod.d}`, `${esc(C.joint.rod.name)} · ${C.joint.perSide} each side, ${fx(C.joint.z, 2)} m apart · N* ${fx(C.joint.Trod, 1)} kN, V* ${fx(C.joint.V, 1)} kN per rod`)}
      ${C.finger ? kpi(r.layout.ports ? "Port root" : "Finger root", `${2 * C.finger.perSide} × M${C.finger.rod.d}`, `M* ${fx(C.finger.Mf, 1)} kN·m (berthing ${fx(C.finger.Fb, 1)} kN on the tip) · N* ${fx(C.finger.Tf, 1)} kN per rod`) : ""}
    </div>`;
  if (G) html += `<h3 class="ghead">Pile guides</h3><div class="kpis">
      ${kpi("Guide frame", `2 × SHS ${G.shs.b} × ${G.shs.t}`, `C350L0, hot-dip galvanised · lever ${fx(G.a, 2)} m · M* ${fx(G.M, 1)} kN·m per arm`)}
      ${kpi("Arm root weld", `${G.weld.weld.leg} mm fillet all round`, `${fx(G.weld.f, 3)} of ${fx(G.weld.weld.perMm, 3)} kN/mm · E49XX, SP`)}
      ${kpi("Base plate", `${G.plate.t} mm G350`, `4 × M${G.rod.d} ${esc(G.rod.name)} per arm, ${fx(G.plate.Trod, 1)} kN each`)}
      ${kpi("Rollers", `${fx(G.H, 1)} kN`, `axle Ø${G.axle.d} A4-70 · ${mm(G.gap)} clearance each side · UHMWPE or polyurethane`)}
    </div>`;
  if (M) html += `<h3 class="ghead">Mooring fittings (each chain)</h3><div class="kpis">
      ${kpi("Shackles", `${M.shackle.wll} t bow`, `two per chain · MBS ${fx(M.shackle.mbs, 0)} kN (${fx(M.shackle.mbsEnd, 0)} kN at end of life) · pin Ø${M.shackle.pin}`)}
      ${kpi("Padeye", `${M.padeye.t} mm G350, HDG`, `hole Ø${M.padeye.dh}, radius ${M.padeye.R} mm · ${M.padeye.weld.leg} mm fillets · 4 × M${M.padeye.rods.d} at ${M.padeye.s} mm`)}
      ${M.nib ? kpi("Concrete nib", `${M.nib.t} mm`, `cast into the shell at each padeye · punching φV ${fx(M.nib.phiV, 0)} kN for T* ${fx(M.T, 0)} kN`) : ""}
      ${kpi("Anchor U-bar", `N${M.ubar.db} galvanised`, `two legs, ${fx(M.ubar.Lsy, 0)} mm embedment into the block`)}
    </div>`;
  if (F) html += `<h3 class="ghead">Frame (${esc(r.project.section.frame || "aluminium")}, ${esc(F.walkway.joined)})</h3>` + table(["Element", "Stringers ×2", "Joists", "Spacing m", "Deck", "Weight kPa"], Object.entries(F).map(([k, f]) => tr([k === "walkway" ? "Walkway" : "Finger", esc(f.stringerDesc), esc(f.joistDesc), fx(f.spacing, 2), esc(r.project.section.deck || "timber"), fx(f.kPa, 3)])));
  html += `<h3 class="ghead">Gangway (${W.alu ? `aluminium ${esc(W.alloy || "")}, ${W.welded ? "welded" : "bolted"}` : "galvanised steel"})</h3><div class="kpis">
      ${W.type === "beam"
        ? kpi("Beam gangway", `${fx(W.L, 1)} m`, `two ${esc(W.desc.split(" stringers")[0])} stringers, ${W.n + 1} cross beams at ${fx(W.a, 2)} m, posts to a ${fx(W.beam.rail, 1)} m handrail · G ${fx(W.G, 2)} kPa`)
        : kpi("Trusses", `${fx(W.L, 1)} m × ${fx(W.h, 2)} m`, `${W.n} panels of ${fx(W.a, 2)} m · Pratt with posts at every panel point · G ${fx(W.G, 2)} kPa`)}
      ${kpi("Serviceability", `${fx(W.dLive * 1000, 0)} mm · ${fx(W.f1, 1)} Hz`, `live deflection ≤ L/${GANGWAY_SLS.deflection}; first frequency ≥ ${GANGWAY_SLS.frequency} Hz`)}
      ${kpi("Hinge (shore)", `pin Ø${W.hinge.pin.d} A4-70`, `${W.hinge.lugT} mm lugs, 2 × 12 mm clevis · V* ${fx(W.hinge.V, 1)} kN, H* ${fx(W.hinge.Hf, 1)} kN per truss · 4 × M${W.hinge.anchor.d} to the abutment`)}
      ${kpi("Rollers (pontoon)", `${W.rollers.wheelWLL} kN wheels`, `axle Ø${W.rollers.axle.d} · runway ${fx(W.rollers.runway, 2)} m (travel ${fx(W.rollers.travel, 2)} m)`)}
      ${kpi("Landing pontoon", `${fx(W.landing.B, 1)} m wide`, `${W.landing.kind !== r.project.type ? "concrete landing · " : ""}reaction ${fx(W.R, 1)} kN · flotation top ${mm(W.landing.top)} above water`)}
    </div>`
    + table(["Member", "Section", "Number", "Length m", "Design action", "Ratio"], W.members.map((m) => tr([esc(m.role), esc(m.desc), m.count, fx(m.length, 2), esc(m.cap), ratio(m.u)])))
    + table(["Joint", "Weld", "Demand kN/mm", "Capacity kN/mm"], Object.entries(W.joints || {}).filter(([k, j]) => k !== "bolted" && j && j.weld).map(([k, j]) => tr([k === "diagonal" ? "Diagonal ends" : k === "post" ? "Post bases" : "Cross beam ends", `${j.weld.leg} mm fillet${W.alu ? ", 5356" : ""}`, fx(j.f, 4), fx(j.weld.perMm, 4)])))
    + `<p class="note mt-sm">Deck: ${W.plank.d} mm extruded planks, ${W.plank.ts} mm skins, spanning ${fx(W.a, 2)} m between cross beams. ${W.alu && W.welded ? `Every welded aluminium part is checked with its heat-affected-zone strength (${esc(W.alloy || "6061-T6")}, AS/NZS 1664.1 Section 7).${W.type === "beam" ? "" : " The top chord is held sideways only by the U-frames, so its buckling length comes from their stiffness."}` : ""} Rods are checked to AS 4100 Cl 9.3.2. Joints are taken over a pile, carrying the in-plan moment of a span between piles (wL²/8) and half the along-arm force.</p>`;
  return html;
}

function pilesPanel() {
  const r = state.result, P = r.piles;
  if (P.type === "chains") return mooringPanel();
  if (P.type === "elastic" || P.type === "arms") return linesPanel();
  const rows = P.results.map((c) => `<tr class="${c === P.gov ? "best" : ""}"><td>${esc(c.combo.name)}</td><td class="num">${fx(c.level, 2)}</td><td class="num">${fx(c.e, 2)}</td><td class="num">${fx(c.H, 1)}</td><td class="num">${fx(c.Mmax, 1)}</td><td class="num">${fx(c.resp.zMax, 2)}</td><td class="num">${fx(c.resp.delta * 1000, 0)}</td><td class="num">${fx(c.brom.Hu, 1)}</td><td>${esc(c.brom.mode)}</td></tr>`).join("");
  return `<div class="kpis">
      <div class="kpi"><div class="k">Pile</div><div class="v">${esc(P.ps.desc)}</div><div class="s">${P.auto ? `chosen from ${P.tried} standard sizes` : "as given"}${P.ps.loss ? ` · ${fx(P.ps.loss, 2)} mm corrosion allowed` : ""}</div></div>
      <div class="kpi"><div class="k">Levels</div><div class="v">${fx(P.pileTop, 2)} / ${fx(P.toe, 2)} m CD</div><div class="s">top / toe · embedded ${fx(P.Lreq, 1)} m below the scoured bed</div></div>
      <div class="kpi"><div class="k">Capacities</div><div class="v">φM ${fx(P.ps.phiM, 0)} kN·m</div><div class="s">φV ${fx(P.ps.phiV, 0)} kN · φg ${fx(P.phiG, 2)}</div></div>
      <div class="kpi"><div class="k">Number</div><div class="v">${P.total}</div><div class="s">${P.n} per arm at ${fx(+r.project.piles.spacing, 1)} m along the walkway${P.spacingClosed ? ` (closed from ${fx(P.spacingGiven, 1)} m)` : ""}</div></div>
      ${P.sls ? `<div class="kpi"><div class="k">SLS deflection</div><div class="v">${fx(Math.max(...P.sls.map((x) => x.delta)) * 1000, 0)} mm</div><div class="s">at the guide, limit ${fx((+r.project.design.pileDeflection || SLS.pileDeflection) * 1000, 0)} mm</div></div>` : ""}
    </div>
    <div class="table-scroll mt-sm"><table class="tight"><thead><tr><th>Case</th><th class="num">Level</th><th class="num">e m</th><th class="num">H* kN</th><th class="num">M* kN·m</th><th class="num">at depth m</th><th class="num">head δ mm</th><th class="num">Rd kN</th><th>Broms mode</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note mt-sm">e is the height of the guide above the scoured bed. M* from an elastic pile on a Winkler subgrade (nh after Terzaghi for sand, k = 67su for clay); Rd from Broms with the soil factored by φg and the pile at φM. Open the Pile view above for the diagram.</p>`;
}

function motionPanel() {
  const r = state.result, d = r.dyn;
  const btn = (i, name, Tn) => `<button type="button" class="case" data-mode="${i}" aria-pressed="${state.view === "modes" && String(state.mode) === String(i)}"><span class="cn">${esc(name)}</span><span class="cf"><b>${fx(Tn, Tn < 1 ? 3 : 2)} s</b></span><span class="ct">${fx(1 / Tn, 2)} Hz</span></button>`;
  return `<p class="note">Natural periods of a ${fx(r.layout.moduleL, 1)} m walkway module on the water (free–free beam on the hydrostatic spring, with added mass). Pick one to see it move. The design wave period is ${fx(+r.project.site.Tp, 1)} s.</p>
    <div class="cases mt-sm">${d.flex.map((m, i) => btn(i, m.name, m.T)).join("")}${btn("roll", "Roll", d.roll)}</div>
    <div class="kpis mt-sm">
      <div class="kpi"><div class="k">Arm swaying on its ${r.piles.type === "piles" ? "piles" : MOOR_NAMES[r.piles.type]}</div><div class="v">${fx(d.sway, 2)} s</div><div class="s">${fx(d.Marm, 0)} t with boats and added water, ${r.piles.n} ${r.piles.type === "piles" ? "piles" : "mooring points"}</div></div>
      ${d.pile ? `<div class="kpi"><div class="k">Pile alone</div><div class="v">${fx(d.pile[0]?.T, 3)} s</div><div class="s">cantilever in the ground, with entrained water</div></div>` : ""}
      <div class="kpi"><div class="k">Heave added mass</div><div class="v">${fx(d.ma, 2)} t/m</div><div class="s">ρπB²/8 (flat-bottomed section)</div></div>
    </div>`;
}

function layoutPanel() {
  const r = state.result, L = r.layout, v = r.vessel, p = r.project, P = r.piles;
  const fingers = L.totalFingers;
  const conc = (p.type === "concrete" || p.type === "attenuator") ? r.floats.walkway.sec.parts.concA * L.totalWalk + r.floats.finger.sec.parts.concA * L.fingerL * fingers : null;
  const row = (a, b, c = "") => `<tr><td>${esc(a)}</td><td class="num">${b}</td><td>${esc(c)}</td></tr>`;
  const W = r.gangwayDesign, C = r.connections;
  const joints = Math.max(0, L.totalModules - L.arms - (L.spine ? 1 : 0) - (L.head ? 1 : 0)) + (L.spine || L.head ? L.arms : 0);
  return `<div class="table-scroll"><table class="tight"><tbody>
    ${row("Design boat", `${fx(v.L, 1)} m ${v.motor ? "motor" : "yacht"}`, `beam ${fx(v.beam, 2)} m, draught ${fx(v.draught, 2)} m (AS 3962 Tables 3.1, 3.2)`)}
    ${row("Layout", esc(SHAPES[L.shape]), L.shape === "custom" ? `${L.runs.length} runs: ${L.runs.map((x) => `${fx(x.lenM, 0)} m`).join(" + ")}; the longest is designed as the arm` : L.shape === "U" ? `two arms at ${fx(L.armSpacing, 1)} m joined by a ${fx(L.head.len, 0)} m head` : L.shape === "comb" ? `${L.arms} arms at ${fx(L.armSpacing, 1)} m, fairway ${fx(L.fairway, 1)} m (≥ 1.5 L = ${fx(L.fairwayNeed, 1)} m); spine ${fx(L.spine.len, 0)} m` : L.spine ? `landward walkway ${fx(L.spine.len, 0)} m` : L.head ? `T-head ${fx(L.head.len, 0)} m` : "")}
    ${L.alongside ? row("Berth length", `${fx(L.berthLen, 2)} m`, "boat length + 10 % (at least 1 m), alongside the walkway") : L.ports ? row("Port gap", `${fx(L.berthW, 2)} m`, "between drive-on jet ski ports") : row("Berth width", `${fx(L.berthW, 2)} m`, "beam + 1.0 m (+1.5 m over 20 m), AS 3962 Table 3.2")}
    ${row("Walkway", `${fx(L.walkW, 2)} × ${fx(L.totalWalk, 1)} m`, `${L.totalModules} modules of ${fx(L.moduleL, 1)} m; ${L.auto?.walkwayWidth ? "width: narrowest that passes every floating check" : "width as given"}`)}
    ${!L.fingers ? "" : row(L.ports ? "Ports" : "Fingers", `${fingers} × ${fx(L.fingerW, 2)} × ${fx(L.fingerL, 1)} m`, `length ≥ 0.8 L (Cl 3.5); ${L.auto?.fingerWidth ? "width: narrowest that passes every floating check" : "width as given"}`)}
    ${row("Landing pontoon", `${fx(W.landing.B, 1)} × ${fx(L.moduleL, 1)} m`, W.landing.kind !== p.type ? "concrete, under the gangway" : "under the gangway")}
    ${row("Gangway", `${fx(r.gangway.length, 1)} m × ${fx(L.gangwayW, 1)} m`, `${W.desc}; slope ≤ 1:${L.slope} at CD${L.accessible ? ", 1:14 for 80 % of the time" : ""}; clear width Table 3.4 for ${L.berths} ${L.accessible ? "accessible" : "general"} berths`)}
    ${P.type === "chains"
      ? row("Mooring chains", `${2 * P.total} × ${fx(P.chainLen, 1)} m`, `Ø${P.d} studless R3; ${fx(2 * P.total * P.chainLen, 0)} m, ${fx((2 * P.total * P.chainLen * CHAIN.mass(P.d)) / 1000, 1)} t in all`) + row("Anchors", P.block.kind === "block" ? `${2 * P.total} × ${fx(P.block.side, 1)} m cube` : `${2 * P.total} ${P.block.kind}`, P.block.kind === "block" ? `${fx(2 * P.total * P.block.side ** 3, 1)} m³ concrete` : P.block.kind === "screw" ? `helical screw anchors, ${P.anchor?.screw ? `${P.anchor.screw.count} × Ø${fx(P.anchor.screw.Dh * 1000, 0)} helix at ${fx(P.anchor.screw.z1, 1)} m` : ""}` : `${fx(P.anchor?.mass, 0)} kg drag embedment anchors`)
      : P.type === "elastic"
      ? row("Elastic lines", `${2 * P.total} × ${fx(P.Le, 1)} m`, `${P.count} × ${fx(P.F, 0)} kN rated units each, riser chain Ø${P.chainD}`) + row("Anchors", `${2 * P.total}`, P.block.kind === "block" ? `${fx(P.block.side, 1)} m concrete blocks, ${fx(2 * P.total * P.block.side ** 3, 1)} m³` : `${P.block.kind} anchors`)
      : P.type === "arms"
      ? row("Mooring arms", `${2 * P.total} × ${fx(P.La, 1)} m`, `CHS ${fx(P.d, 1)} × ${fx(P.t, 1)} C350L0 HDG, pins Ø${P.pin?.d} A4-70 both ends`)
      : row("Guide piles", `${P.total} × ${fx(P.pileTop - P.toe, 1)} m`, `${P.ps.desc}; ${fx((P.pileTop - P.toe) * P.total, 0)} m in all`) + (r.guides ? row("Pile guides", `${P.total}`, `2 × SHS ${r.guides.shs.b} × ${r.guides.shs.t} each, rollers for ${fx(r.guides.H, 1)} kN`) : "")}
    ${row("Gangway structure", `${fx((W.sw.kgPerM * W.L) / 1000, 2)} t`, `${W.alu ? `aluminium ${W.alloy || "6061-T6"}` : "galvanised steel"} ${W.type === "beam" ? "beam" : "truss"} members and deck planks; hinge pins Ø${W.hinge.pin.d}, roller axles Ø${W.rollers.axle.d}, ${W.rollers.wheelWLL} kN wheels`)}
    ${r.frames ? row("Frame", `${fx(r.frames.walkway.kPa * L.walkW * L.totalWalk / 9.80665 + r.frames.finger.kPa * L.fingerW * L.fingerL * fingers / 9.80665, 1)} t`, `stringers ${r.frames.walkway.stringerDesc}, joists ${r.frames.walkway.joistDesc} at ${fx(r.frames.walkway.spacing, 2)} m`) : ""}
    ${P.type === "chains" && P.fittings ? row("Chain fittings", `${4 * P.total} shackles · ${2 * P.total} padeyes`, `${P.fittings.shackle.wll} t bow shackles; ${P.fittings.padeye.t} mm padeyes${P.fittings.nib ? `, ${P.fittings.nib.t} mm cast-in nibs` : ""}${P.fittings.ubar ? `; N${P.fittings.ubar.db} U-bars in the blocks` : ""}`) : ""}
    ${row("Joint rods", `${joints * 2 * C.joint.perSide}${C.finger ? ` + ${fingers * 2 * C.finger.perSide}` : ""}`, `M${C.joint.rod.d} at module joints${C.finger ? `, M${C.finger.rod.d} at finger roots` : ""}, ${C.joint.rod.name}`)}
    ${conc ? row("Concrete in the pontoons", `${fx(conc, 1)} m³`, "shell only") : ""}
    ${row("Deck area", `${fx(L.walkW * L.totalWalk + L.fingerW * L.fingerL * fingers, 0)} m²`, "")}
  </tbody></table></div>`;
}

function verifyPanel() {
  const V = state.verify;
  if (!V) return `<p class="note">Runs every part of the engine against an independent closed-form answer: beam theory, beams on elastic foundations, free–free vibration, hydrostatics and the wall-sided formula, wave theory, AS 4100, AS 3600 bending and shear, Broms and the layered-ground mechanism, weak rock, H-pile, filled-tube and FRP sections, the steel box girder, screw anchors, AS/NZS 1170.2 and AS 2159 tables. The same checks run in CI on every change.</p><button type="button" class="btn btn-primary btn-sm mt-sm" data-verify>Run the checks</button>`;
  const done = V.rows.filter(Boolean), ok = done.filter((x) => x.ok).length;
  return `<p><b>${ok} of ${done.length} pass</b>${V.done ? "" : " · running…"}</p>` + done.map((c) => `<div class="chk ${c.ok ? "" : "bad"}"><div class="chk-head"><span class="chk-n">${esc(c.name)}<small>${esc(c.ref)}</small></span><span class="pill ${c.ok ? "good" : "bad"}">${c.ok ? "✓" : "✕"}</span></div>
    <table class="tight"><tbody>${c.rows.map((x) => `<tr><td>${esc(x.what)}</td><td class="num">Pontoon ${fx(x.got, 6)}</td><td class="num">reference ${fx(x.want, 6)}</td><td class="num">${x.err < 1e-12 ? "exact" : `rel. ${x.err.toExponential(1)}`}</td></tr>`).join("")}</tbody></table></div>`).join("");
}

function basisPanel() {
  const r = state.result;
  const flags = [["AS 2159 φgb", PHI_GB.src + " — from a secondary source, confirm."], ["Corrosion", CORROSION.src], ["Timber", TIMBER.src], ["Steel plate grade", "Grade 350 plate yield by thickness per AS/NZS 3678; confirm for the mill certificate."],
    ["AS 4997 design life", DESIGN_LIFE.src], ["SLS", `${SLS.src}; pile deflection limit is a project criterion`], ["AS 1170.4 spectrum", `${SPECTRUM.src}; elastic response (μ = 1, Sp = 1)`],
    ["Aluminium", `${ALUMINIUM.src}: Fty ${ALUMINIUM.fty}, Ftu ${ALUMINIUM.ftu}, Fsy ${ALUMINIUM.fsy} MPa; welded Ftyw ${ALUMINIUM.ftyw}, Ftuw ${ALUMINIUM.ftuw}, Fsuw ${ALUMINIUM.fsuw} MPa within ${ALUMINIUM.haz} mm of a weld; φy ${ALUMINIUM.phiY}, φu ${ALUMINIUM.phiU}, φc ${ALUMINIUM.phiC}, φb ${ALUMINIUM.phiB}, φv ${ALUMINIUM.phiV}`],
    ["Aluminium buckling constants", "Bc, Dc, Bp, Dp, Bbr, Dbr, Bs, Ds from the AS/NZS 1664.1 Table 3.3(C)/(D) formulas (artificially aged unwelded; non-aged formulas with the welded strengths). The Verification tab reproduces Cc ≈ 66 and S1 ≈ 21 for 6061-T6."],
    ["Aluminium welds", `Fillet weld shear of the filler (5356: ${ALUMINIUM.filler["5356"]} MPa) and the base metal Fsuw, φ ${ALUMINIUM.phiW} (conservative); pin bearing ${ALUMINIUM.bearingPin} Ftuw`],
    ["Gangway U-frame", `${RESTRAINT.src}`], ["Handrails", HANDRAIL.src], ["Pins", PIN.src], ["Gangway rollers", GANGWAY_ROLLER.src], ["Shackles", SHACKLE.src],
    ["Gangway SLS", GANGWAY_SLS.src], ["Chain", CHAIN.src], ["Anchor block", ANCHOR.src], ["Fairway", FAIRWAY.src],
    ["Aluminium alloys", ALLOYS.src], ["FRP piles", FRP.src], ["Concrete-filled tubes", CFST.src], ["Screw anchors", SCREW.src], ["Drag anchors", DRAG.src], ["Elastic lines", ELASTIC.src], ["Mooring arms", ARMS.src],
    ["Ferry landing", USES.ferry.src], ["Jet ski dock", USES.jetski.src], ["Work pontoon", USES.work.src]];
  return `<h3 class="ghead">Standards</h3><ul class="plain">${Object.values(REF).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
    <h3 class="ghead">To confirm before issue</h3><ul class="plain">${flags.map(([a, b]) => `<li><b>${esc(a)}:</b> ${esc(b)}</li>`).join("")}</ul>
    <h3 class="ghead">How it works</h3><ul class="plain">
    <li>Floating checks use the exact immersed shape of the section at any heel (polygon clipping), so they hold beyond small angles. Verification shows they reproduce the wall-sided formula.</li>
    <li>Longitudinal bending uses a finite element beam on the hydrostatic spring (γw × waterplane width). Live load cases are 3 kPa on half the length and 4.5 kN at L/2 and L/4. The wave is H1 = 1.67 Hs passing along the pontoon at 16 phases.</li>
    <li>Lateral loads use AS 3962 Cl 4.2 combinations at HAT + sea level rise, at LAT and, with surge, at the storm level. Berthing is AS 3962:2020 Cl 4.9: perpendicular at 0.3 m/s (0.2 m/s from 25 m to 34 m, 0.15 m/s over 34 m), taken at the mid-point (Ce = 1, above the quarter-point minimum), with the Table 4.6 minimum displacement and added mass Cm = 1 + 2D/B (PIANC 2002). The energy is shared by the fender and the piles of one module in series.</li>
    <li>Widths left blank are the narrowest that pass every floating check. A light, shallow pontoon keeps its opposite chine under water by its draft, not its width (the heel edge drop under a half-width load is about 0.75q/γw whatever the width), so Modular adds a second layer of cubes and then ballast before it widens. When nothing passes, the usual width is kept.</li>
    <li>Pile actions come from an elastic pile on a Winkler subgrade. Pile shear is the largest shear anywhere along the pile from that solution. Precast piles count their ties or spiral (AS 3600 Cl 8.2, θv = 36°). When no standard pile works, the spacing is closed 1 m at a time down to 4 m. Ground resistance is Broms (1964) for free-head piles with the soil factored by φg (AS 2159 Cl 4.3) and the pile at its design moment.</li>
    <li>Natural modes come from the same beam with the consistent mass matrix and heave added mass.</li>
    <li>Serviceability (AS 4997 Cl 4.3): wind at 1/25 with unfactored current and waves; the pile head deflection at the guide is limited to the project criterion, and the pile is sized for it.</li>
    <li>Earthquake (AS 1170.4): the arm, its boats and its sway added mass (ρπT²/2 per metre) move with the piles. The sway period comes from the pile head stiffness, and Cd(T) = Ch(T)·kpZ·Sp/μ from Table 6.4. Pile self-inertia uses the spectrum plateau. Combination G + Eu (AS/NZS 1170.0 Cl 4.2.2).</li>
    <li>Connections: module joints carry the in-plan moment over a pile and half the along-arm force through two lines of rods; finger roots carry berthing on the tip or the moored boat's beam-on load. Rods to AS 4100 Cl 9.3.2. Pile guides are two SHS cantilevers around the pile, with their root welds (leg no larger than the wall), base plates and roller axles checked.</li>
    <li>Gangway: two Pratt side trusses solved by the stiffness method for full, half-span and moving point loads (AS 3962 Cl 4.5) with the AS/NZS 1170.1 handrail loads, and wind through plan bracing. Each member group (chords, posts, diagonals, cross beams, bracing) is the lightest section that passes; aluminium uses heat-affected-zone strengths at every weld (AS/NZS 1664.1 Section 7). The top chord's buckling length comes from the U-frame stiffness (posts and cross beams). Deflection and frequency come from the same truss. Welds, deck planks, the hinge (pin, lugs, clevis, weld, anchors) and the rollers (axle, wheel, runway length over the tide) are checked. The dead load is raised to the designed self-weight. The landing pontoon is widened (or made concrete for a framed or modular marina) until it keeps the 50 mm reserve.</li>
    <li>Framed pontoons: two stringers carry the module's bending on the water (their EI is the stiffness used), joists span between them under the deck, and the deck spans between joists at the widest spacing that works. Aluminium stringers with welded joists use the welded strength along the span. Fingers also check the root moment in plan through the stringers.</li>
    <li>Chain fittings: bow shackles at both ends (MBS ≥ FOS × T after corrosion, through an enlarged end link), a galvanised padeye on a through-bolted base plate (with a punching check of the cast-in nib for concrete pontoons), and a galvanised U-bar developed in the anchor block.</li>
    <li>Chains: catenary to the touch-down point (T = H + wh), studless R3 chain with diameter loss over the life, dead-weight anchor blocks against sliding, and the hanging chain weight on the pontoon.</li>
    <li>Ground and piles: one to three layers of sand, clay or weak rock. One soil layer uses Broms; layered ground and rock use the general limit-equilibrium mechanism (short pile rotating, long pile hinging) with Reese (1997) weak rock, a subgrade from the same layers, and a rock socket of at least 2D. H-piles are checked about both axes (AS 4100, lateral-torsional buckling across the arm), concrete-filled tubes by the plastic stress distribution (AS/NZS 2327), FRP tubes with the supplier's values reduced for water (ACI 440.1R).</li>
    <li>Moorings: elastic lines are solved pair by pair for the offset at which the pulls balance the load, then checked for rated load, sway, chain, shackles, reserve buoyancy and anchor. Fixed arms are pinned struts to the quay, checked for axial force with self-weight bending, slope and pins. Screw anchors by the individual bearing method; drag anchors by holding efficiency.</li>
    <li>Uses and layouts: ferry landings (5 kPa crowd) and work pontoons berth alongside; jet ski docks get a drive-on port per craft. U layouts and drawn layouts are designed on their longest run. Steel pontoons: hull girder with effective widths, plates and stiffeners (box) or tube bending and cross beams (tubes).</li>
    <li>Revit: the IFC4 file holds IfcSlab pontoons with IfcReinforcingMesh, IfcPile piles (I-shape profiles for H-piles) with IfcReinforcingBar for precast piles, IfcMember guide frames, IfcMechanicalFastener joint rods, the gangway member by member (truss or beam), chains, elastic lines and arms, anchor blocks, screw and drag anchors, and the quay wall. Each carries a PT_Design property set with its design results, plus MarineTwin's MT_Common.</li></ul>
    <p class="note">Calculated in ${fx(state.ms, 0)} ms. Pontoon ${esc(T.version || "")}.</p>`;
}

// ------------------------------------------------------------------ drawings

const DRAW_STATUS = [["Preliminary", "Preliminary"], ["For review", "For review"], ["For tender", "For tender"], ["For construction", "For construction"]];
let sheetCache = { key: null, sheets: null };
function drawMeta() {
  const d = state.project.drawing || {};
  return { status: d.status || "Preliminary", rev: d.rev || "A", drawn: d.drawn ?? (T.me?.name || ""), checked: d.checked || "", prefix: d.prefix || "PT", version: T.version || "" };
}
function sheetsNow() {
  const meta = drawMeta(), key = JSON.stringify([state.ms, state.result?.project?.name, meta, state.result?.worst?.ratio]);
  if (sheetCache.key !== key || sheetCache.r !== state.result) sheetCache = { key, r: state.result, sheets: buildSheets(state.result, meta) };
  return sheetCache.sheets;
}
function drawingsPanel() {
  let sheets;
  try { sheets = sheetsNow(); } catch (e) { return `<div class="note-box">The drawings could not be built for this design: ${esc(e.message)}</div>`; }
  const m = drawMeta(), cur = Math.min(state.sheet || 0, sheets.length - 1), sh = sheets[cur];
  const field = (id, label, v, ph = "") => `<label class="dw-field"><span>${label}</span><input id="${id}" value="${esc(v)}" placeholder="${esc(ph)}" maxlength="40"></label>`;
  return `<div class="dw-bar">
      <label class="dw-field"><span>Status</span><select id="dw-status">${DRAW_STATUS.map(([k, n]) => `<option value="${k}"${k === m.status ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      ${field("dw-rev", "Revision", m.rev)}${field("dw-prefix", "Drawing prefix", m.prefix)}${field("dw-drawn", "Drawn", m.drawn)}${field("dw-checked", "Checked", m.checked, "name")}
      <div class="dw-dl">
        <button type="button" class="btn btn-primary btn-sm" data-dl="pdf">PDF, all sheets</button>
        <button type="button" class="btn btn-ghost btn-sm" data-dl="dxf">DXF, all sheets</button>
        <button type="button" class="btn btn-ghost btn-sm" data-dl="dxf1">DXF, this sheet</button>
        <button type="button" class="btn btn-ghost btn-sm" data-dl="csv">Schedules (CSV)</button>
      </div>
    </div>
    <div class="dw-sheets" role="tablist">${sheets.map((x, i) => `<button type="button" role="tab" data-sheet="${i}" aria-selected="${i === cur}"><b>${esc(m.prefix)}-${esc(x.no)}</b><small>${esc(x.title)}</small></button>`).join("")}</div>
    <div class="dw-preview">${toSVG(sh)}</div>
    <p class="note">A1 sheets at true scale, generic title block. Every number on them comes from this calculation, so the drawings change with the design. The DXF has one layer per element (S-PONT, S-PILE, S-REBAR, S-DIMS…) in millimetres at paper scale, all sheets side by side; in Revit use Insert → Import CAD into a drafting view, or open it in AutoCAD.</p>`;
}
function drawingDownload(kind) {
  const sheets = sheetsNow(), m = drawMeta(), name = (state.project.name || "pontoon").replace(/[^\w-]+/g, "_");
  if (kind === "pdf") download(`${name}_drawings.pdf`, toPDF(sheets, { title: `${state.project.name || "Pontoon"} drawings`, author: m.drawn }), "application/pdf");
  else if (kind === "dxf") download(`${name}_drawings.dxf`, toDXF(sheets), "application/dxf");
  else if (kind === "dxf1") { const sh = sheets[Math.min(state.sheet || 0, sheets.length - 1)]; download(`${name}_${m.prefix}-${sh.no}.dxf`, toDXF([sh]), "application/dxf"); }
  else if (kind === "csv") download(`${name}_schedules.csv`, schedulesCSV(state.result), "text/csv");
  toast(kind === "pdf" ? "Drawings saved as PDF." : kind === "csv" ? "Schedules saved." : "DXF saved. In AutoCAD open it; in Revit use Insert → Import CAD.");
}
$("#dpanel").addEventListener("change", (ev) => {
  const t = ev.target;
  if (!t.id || !t.id.startsWith("dw-")) return;
  const k = t.id.slice(3), d = (state.project.drawing ||= {});
  d[k] = t.value.trim();
  scheduleSave(); renderPanel();
});

// tabs and view buttons
$("#dtabs").addEventListener("click", (ev) => { const b = ev.target.closest("[data-tab]"); if (!b) return; state.tab = b.dataset.tab; renderTabs(); renderPanel(); });
$("#dpanel").addEventListener("click", (ev) => {
  const c = ev.target.closest("[data-chk]");
  if (c) { const k = c.dataset.chk; state.open.has(k) ? state.open.delete(k) : state.open.add(k); renderPanel(); return; }
  const m = ev.target.closest("[data-mode]");
  if (m) { state.mode = m.dataset.mode === "roll" ? "roll" : +m.dataset.mode; state.view = "modes"; renderView(); renderPanel(); $("#view").scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
  if (ev.target.closest("[data-compare]")) { runCompare(); return; }
  const sb = ev.target.closest("[data-sheet]");
  if (sb) { state.sheet = +sb.dataset.sheet; renderPanel(); return; }
  const dl = ev.target.closest("[data-dl]");
  if (dl) { if (state.result) drawingDownload(dl.dataset.dl); return; }
  const u = ev.target.closest("[data-use]");
  if (u) { useOption(u.dataset.use); return; }
  if (ev.target.closest("[data-verify]")) { state.verify = { rows: [], done: false }; run("verify"); setBusy(true, "Running checks…"); renderPanel(); }
});
$(".ov-tr").addEventListener("click", (ev) => {
  const v = ev.target.closest("[data-view]"), l = ev.target.closest("[data-level]");
  if (v) { state.view = v.dataset.view; renderView(); }
  if (l) { state.level = l.dataset.level; renderView(); }
});
$("#legend").addEventListener("click", (ev) => { const b = ev.target.closest("[data-heel]"); if (b) { state.heelWhich = b.dataset.heel; renderView(); } });

// ------------------------------------------------------------------ projects

async function api(path, opt = {}) {
  const r = await fetch(T.api + path, { credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, ...opt });
  if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || r.statusText), { status: r.status });
  return r.json();
}
let saveTimer;
function scheduleSave() {
  $("#saveState").textContent = "Editing…";
  $("#saveState").className = "save-state";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 1200);
}
async function save() {
  const data = JSON.parse(JSON.stringify(state.project));
  try { localStorage.setItem("pontoon-last", JSON.stringify({ id: state.id, data })); } catch (e) { /* private mode */ }
  if (state.offline) { $("#saveState").textContent = "Saved on this device"; return; }
  try {
    const r = state.id ? await api(`/projects/${state.id}`, { method: "PUT", body: JSON.stringify({ data }) }) : await api(`/projects`, { method: "POST", body: JSON.stringify({ data }) });
    state.id = r.id; state.version = r.version;
    history.replaceState(null, "", `${T.base}p/${r.id}`);
    $("#saveState").textContent = "Saved";
    $("#saveState").className = "save-state saved";
  } catch (e) { $("#saveState").textContent = "Not saved: " + e.message; }
}
async function openDrawer() {
  $("#drawer").classList.remove("hidden");
  const list = $("#projList");
  list.innerHTML = `<div class="note">Loading…</div>`;
  try {
    const { projects } = await api("/projects");
    list.innerHTML = projects.length ? projects.map((p) => `<div class="proj ${p.id === state.id ? "current" : ""}" data-open="${p.id}"><span class="pn">${esc(p.name)}</span><span class="pm">${esc(KIND_NAMES[p.kind] || p.kind)} · ${new Date(p.updated * 1000).toLocaleString()}</span><span class="row" style="gap:6px"><button class="linkish" data-dup="${p.id}">Duplicate</button><button class="linkish" data-del="${p.id}">Delete</button></span></div>`).join("")
      : `<div class="note">No projects yet.</div>`;
  } catch (e) { list.innerHTML = `<div class="note">Projects are kept on this device only here (${esc(e.message)}).</div>`; }
}
$("#btnProjects").addEventListener("click", openDrawer);
$("#drawer").addEventListener("click", async (ev) => {
  if (ev.target === $("#drawer") || ev.target.closest("[data-close]")) { $("#drawer").classList.add("hidden"); return; }
  const nw = ev.target.closest("[data-new]");
  if (nw) { newProject(nw.dataset.new); return; }
  const del = ev.target.closest("[data-del]"), dup = ev.target.closest("[data-dup]"), open = ev.target.closest("[data-open]");
  try {
    if (del) {
      ev.stopPropagation();
      if (!confirm("Delete this project? Its earlier versions go with it.")) return;
      await api(`/projects/${del.dataset.del}`, { method: "DELETE" });
      if (+del.dataset.del === state.id) state.id = null;
      openDrawer(); return;
    }
    if (dup) { ev.stopPropagation(); loadProject(await api(`/projects/${dup.dataset.dup}/duplicate`, { method: "POST", body: "{}" })); $("#drawer").classList.add("hidden"); return; }
    if (open) { loadProject(await api(`/projects/${open.dataset.open}`)); $("#drawer").classList.add("hidden"); }
  } catch (e) { toast(e.message, true); }
});
function loadProject(r) {
  state.id = r.id; state.version = r.version;
  state.project = complete(r.data);
  state.result = null;
  $("#projectName").value = state.project.name;
  history.replaceState(null, "", `${T.base}p/${r.id}`);
  $("#saveState").textContent = "Saved"; $("#saveState").className = "save-state saved";
  renderInputs(); run("analyse"); setBusy(true, "Calculating…");
}
function newProject(kind) {
  state.id = null;
  state.project = complete({ type: kind, name: `${KIND_NAMES[kind]} pontoon` });
  state.result = null;
  $("#projectName").value = state.project.name;
  $("#drawer").classList.add("hidden");
  renderInputs(); run("analyse"); save();
}
$("#projectName").addEventListener("input", (ev) => { state.project.name = ev.target.value; scheduleSave(); });

// ------------------------------------------------------------------ IFC and report

function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("#btnIFC").addEventListener("click", () => {
  if (!state.result) return;
  const name = (state.project.name || "pontoon").replace(/[^\w-]+/g, "_");
  download(`${name}.ifc`, exportIFC(state.result, { author: T.me?.name || "" }), "application/x-step");
  toast("IFC saved. In Revit: Insert → Link IFC (or File → Open → IFC).");
});

$("#btnDrawings").addEventListener("click", () => {
  state.tab = "drawings"; renderTabs(); renderPanel();
  $("#dtabs").scrollIntoView({ behavior: "smooth", block: "start" });
});

function reportInputs() {
  const p = state.project;
  return spec(p).map((G) => {
    const rows = G.items.filter((it) => (!it.show || it.show(p)) && it.k).map((it) => {
      let v = get(p, it.k);
      if (v === null || v === undefined || v === "") v = "auto";
      else if (typeof v === "boolean") v = v ? "Yes" : "No";
      else if (it.options) { const o = it.options.find((o) => String(o[0]) === String(v)); v = o ? o[1] : v; }
      else v = `${v} ${it.u || ""}`;
      return `<tr><td>${esc(it.l)}</td><td>${esc(v)}</td></tr>`;
    }).join("");
    return `<tr><th colspan="2" style="text-align:left">${esc(G.g)}</th></tr>${rows}`;
  }).join("");
}
$("#btnReport").addEventListener("click", () => {
  const r = state.result;
  if (!r) return;
  const p = r.project;
  let img = "";
  if (view3d && state.view === "layout") { try { img = `<img src="${view3d.snapshot()}" style="width:100%;max-height:9cm;object-fit:contain">`; } catch (e) { /* none */ } }
  const groups = [...new Set(r.checks.map((c) => c.group))];
  const checks = groups.map((g) => `<h2>${esc(g)}</h2>` + r.checks.filter((c) => c.group === g).map((c) => `<div style="page-break-inside:avoid"><h3>${esc(c.name)} — ${c.ratio === null ? "information" : `ratio ${fx(c.ratio, 3)}`} ${c.pass ? "✓" : "✕"}</h3><p><i>${esc(c.src)}</i>. ${c.ratio === null ? `${fx(c.value, 4)} ${esc(c.unit)}` : `${fx(c.value, 4)} ${esc(c.unit)} ${c.sense === "min" ? "≥" : "≤"} ${fx(c.limit, 4)} ${esc(c.unit)}`}</p>${c.working.length ? `<ol>${c.working.map((w) => `<li>${esc(w)}</li>`).join("")}</ol>` : ""}</div>`).join("")).join("");
  $("#report").innerHTML = `<div class="wrap"><h1>${esc(p.name)} · ${esc(r.kindName)}</h1>
    <p>Pontoon ${esc(T.version || "")} · ${new Date().toLocaleString()}${T.me?.name ? ` · ${esc(T.me.name)}` : ""}</p>
    <h2>Result</h2><p><b>${r.pass ? "Every check passes." : `${r.checks.filter((c) => !c.pass).length} checks are not met.`}</b> Highest ratio ${fx(r.worst?.ratio, 3)}: ${esc(r.worst?.group)} — ${esc(r.worst?.name)}.</p>
    ${r.advice.map((a) => `<p><b>${esc(a.src)}:</b> ${esc(a.text)}</p>`).join("")}
    ${img}<h2>Layout</h2>${layoutPanel()}<h2>Inputs</h2><table>${reportInputs()}</table>
    <div class="page"></div><h2>Loads</h2>${loadsPanel()}<h2>${r.piles.type === "piles" ? "Piles" : "Moorings"}</h2>${pilesPanel()}${mooringSVG(r, { width: 900, height: r.piles.type === "piles" ? 460 : 420 })}<h2>Details</h2>${detailsPanel()}
    <div class="page"></div><h2>Stability</h2>${heelSVG(r, "walkway", { width: 900, height: 380 })}${heelSVG(r, "finger", { width: 900, height: 380 })}
    <div class="page"></div><h1>Checks, with working</h1>${checks}
    <div class="page"></div><h2>Natural periods</h2><p>${r.dyn.flex.map((m) => `${esc(m.name)} ${fx(m.T, 3)} s`).join(" · ")} · Roll ${fx(r.dyn.roll, 2)} s · Arm sway ${fx(r.dyn.sway, 2)} s</p>
    <h2>Design basis</h2>${basisPanel()}</div>`;
  setTimeout(() => window.print(), 50);
});

// ------------------------------------------------------------------ start

$("#inputs").addEventListener("input", onInput);
$("#inputs").addEventListener("click", onClick);
window.addEventListener("resize", () => { if (state.view === "section" || state.view === "pile") renderView(); });
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") $("#drawer").classList.add("hidden"); });

async function start() {
  let opened = null;
  try {
    if (T.openId) opened = await api(`/projects/${T.openId}`);
    else { const { projects } = await api("/projects"); if (projects.length) opened = await api(`/projects/${projects[0].id}`); }
  } catch (e) { state.offline = true; }
  if (opened) { loadProject(opened); return; }
  let last = null;
  try { last = JSON.parse(localStorage.getItem("pontoon-last") || "null"); } catch (e) { /* none */ }
  state.project = complete(last?.data || {});
  $("#projectName").value = state.project.name;
  renderInputs(); renderTabs(); run("analyse"); setBusy(true, "Calculating…");
  if (!state.offline) save();
}
start();
