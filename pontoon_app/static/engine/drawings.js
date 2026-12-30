// Construction drawing sheets, drawn from the design itself: every size, level, bar and member on
// them is read from the analysis result (and the same layout geometry as the 3D view and the IFC
// model), so the drawings, the calculations and the Revit model cannot disagree.
//
//   PT-000  Cover: drawing list, design criteria, general notes, key plan
//   PT-100  General arrangement plan, dimensioned, with pile and berth marks and setting-out axes
//   PT-101  Elevation along the arm and cross-section through it, with the water levels and the seabed
//   PT-200  Pontoon sections and module plan: shell and reinforcement, frame, floats or cubes
//   PT-300  Guide piles: typical pile, pile section and reinforcement, pile schedule
//           (chain moorings instead: chain, anchor block, padeye and shackle, anchor schedule)
//   PT-400  Gangway: truss elevation, plan, cross-section, hinge and roller details, member schedule
//   PT-500  Connections: module joint, finger root, pile guide frame
//   PT-600  Schedules: quantities, reinforcement, members
//
// A1 sheets (841 × 594 mm), dimensions in millimetres, levels in metres to Chart Datum.

import { Sheet, textWidth, rlTxt, wrap } from "./sheetout.js";
import { layoutGeometry } from "./geometry.js";
import { deckLive, USES } from "./codes.js";

export const A1 = [841, 594];
// AS 1100.101 preferred scales
const SCALES = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
const mm = (v) => Math.round(v * 1000);
const f = (v, d = 0) => (Number.isFinite(+v) ? (+(+v).toFixed(d)).toLocaleString("en-AU", { maximumFractionDigits: d, minimumFractionDigits: d }) : "–");
const f0 = (v) => (Number.isFinite(+v) ? String(Math.round(+v)) : "–");

/** Standard steel reinforcing meshes (AS/NZS 4671 SL, 200 mm square unless noted): name, bar Ø, area mm²/m. */
export const MESH = [
  ["SL62", 6.0, 141], ["SL72", 6.75, 179], ["SL82", 7.6, 227], ["SL92", 8.6, 290], ["SL102", 9.5, 354],
  ["SL81", 7.6, 454, 100], ["SL101", 9.5, 709, 100],
];
/** The lightest standard mesh with at least the area the design uses. */
export function meshFor(area) {
  const m = MESH.find((x) => x[2] >= area - 1e-9) || MESH[MESH.length - 1];
  return { name: m[0], d: m[1], area: m[2], pitch: m[3] || 200 };
}
const STEEL_DENSITY = 7850, ALU_DENSITY = 2700;

// ------------------------------------------------------------------ views

/** A view: model metres → paper millimetres at a standard scale that fits the box. */
function view(sh, box, ext, { title, den = null, flipX = false } = {}) {
  const [bx0, by0, bx1, by1] = box, w = bx1 - bx0, h = by1 - by0 - 12;
  const ew = Math.max(1e-6, ext.x1 - ext.x0), eh = Math.max(1e-6, ext.y1 - ext.y0);
  const need = Math.max((ew * 1000) / w, (eh * 1000) / h);
  den ||= SCALES.find((s) => s >= need) || Math.ceil(need);
  const k = 1000 / den;
  const cx = (bx0 + bx1) / 2, cy = by0 + 12 + h / 2, mx = (ext.x0 + ext.x1) / 2, my = (ext.y0 + ext.y1) / 2;
  const P = (x, y) => [cx + (flipX ? -1 : 1) * (x - mx) * k, cy + (y - my) * k];
  const V = {
    sh, k, den, P,
    line: (x1, y1, x2, y2, L) => { const a = P(x1, y1), b = P(x2, y2); sh.line(a[0], a[1], b[0], b[1], L); return V; },
    rect: (x0, y0, x1, y1, L, o) => { const a = P(x0, y0), b = P(x1, y1); sh.rect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), L, o); return V; },
    poly: (pts, L, o) => { sh.poly(pts.map(([x, y]) => P(x, y)), L, o); return V; },
    circle: (x, y, r, L, o) => { const a = P(x, y); sh.circle(a[0], a[1], Math.max(0.35, r * k), L, o); return V; },
    arc: (x, y, r, a0, a1, L) => { const a = P(x, y); sh.arc(a[0], a[1], r * k, a0, a1, L); return V; },
    text: (x, y, s, o) => { const a = P(x, y); sh.text(a[0], a[1], s, o); return V; },
    /** Dimension between model points, offset off paper mm; text defaults to the length in mm. */
    dim: (x1, y1, x2, y2, off, t, o) => { const a = P(x1, y1), b = P(x2, y2); sh.dim(a[0], a[1], b[0], b[1], off, t ?? f0(Math.hypot(x2 - x1, y2 - y1) * 1000), o); return V; },
    hatch: (pts, o) => { sh.hatch(pts.map(([x, y]) => P(x, y)), o); return V; },
    level: (x, y, name, rl, o) => { const a = P(x, y); sh.level(a[0], a[1], name, rl, o); return V; },
    leader: (x, y, ex, ey, lines, o) => { const a = P(x, y); sh.leader(a[0], a[1], a[0] + ex, a[1] + ey, lines, o); return V; },
  };
  // the view title, underlined, with its scale
  if (title) {
    const tx = bx0 + 2, ty = by0 + 4;
    sh.text(tx, ty + 2.5, title.toUpperCase(), { h: 3.5, bold: true });
    sh.line(tx, ty + 1.2, tx + textWidth(title.toUpperCase(), 3.5, true), ty + 1.2, "S-TITLE");
    sh.text(tx, ty - 2.6, `SCALE 1:${den}`, { h: 2.2 });
  }
  sh.views.push({ title, den });
  return V;
}

// ------------------------------------------------------------------ sheet frame and title block

const TB = { x0: 641, x1: 831, y0: 10, y1: 72 };

function frame(sh, r, meta, sheetsTotal) {
  sh.rect(20, 10, 831, 584, "S-SHEET");
  // title block
  const { x0, x1, y0, y1 } = TB;
  sh.rect(x0, y0, x1, y1, "S-SHEET");
  const row = (y) => sh.line(x0, y, x1, y, "S-TITLE");
  row(60); row(48); row(30); row(20);
  sh.line(x0 + 95, y0, x0 + 95, 30, "S-TITLE"); sh.line(x0 + 140, y0, x0 + 140, 20, "S-TITLE");
  sh.line(x0 + 95, 20, x0 + 95, 30, "S-TITLE");
  const lab = (x, y, t) => sh.text(x, y, t, { h: 1.6, L: "S-TITLE" });
  lab(x0 + 2, 69.2, "PROJECT");
  sh.text(x0 + 2, 62.6, clip(r.project.name || "Pontoon", 180, 3.2, true), { h: 3.2, bold: true });
  lab(x0 + 2, 57.2, "DRAWING TITLE");
  const tl = wrap(sh.title.toUpperCase(), 184, 3.2, true).slice(0, 2);
  tl.forEach((t, i) => sh.text(x0 + 2, 52 - i * 4.6 + (tl.length === 1 ? -2 : 0), t, { h: 3.2, bold: true }));
  lab(x0 + 2, 45.2, "STATUS");
  sh.text(x0 + 2, 39.5, (meta.status || "PRELIMINARY").toUpperCase(), { h: 3.0, bold: true, L: meta.status === "For construction" ? "S-TEXT" : "S-REBAR" });
  sh.text(x0 + 2, 33.6, meta.status === "For construction" ? "Issued for construction." : "Not for construction. Values marked “to confirm” in the design basis must be checked first.", { h: 1.6 });
  sh.line(x0 + 120, 30, x0 + 120, 48, "S-TITLE");
  lab(x0 + 122, 45.2, "DESIGNED / DRAWN");
  sh.text(x0 + 122, 39.5, clip(meta.drawn || "–", 66, 2.4), { h: 2.4 });
  lab(x0 + 122, 36.2, "CHECKED");
  sh.text(x0 + 122, 31.5, clip(meta.checked || "–", 66, 2.4), { h: 2.4 });
  lab(x0 + 2, 27.2, "DATE");
  sh.text(x0 + 2, 22.4, meta.date, { h: 2.4 });
  sh.line(x0 + 32, 20, x0 + 32, 30, "S-TITLE"); sh.line(x0 + 62, 20, x0 + 62, 30, "S-TITLE");
  lab(x0 + 34, 27.2, "SCALE");
  const dens = [...new Set(sh.views.map((v) => v.den).filter(Boolean))];
  sh.text(x0 + 34, 22.4, dens.length === 1 ? `1:${dens[0]} @ A1` : dens.length ? "AS SHOWN @ A1" : "NTS", { h: 2.4 });
  lab(x0 + 64, 27.2, "SHEET");
  sh.text(x0 + 64, 22.4, `${meta.index} of ${sheetsTotal}`, { h: 2.4 });
  lab(x0 + 97, 27.2, "SIZE");
  sh.text(x0 + 97, 22.4, "A1", { h: 2.4 });
  lab(x0 + 2, 17.2, "DRAWING No.");
  sh.text(x0 + 2, 11.8, `${meta.prefix || "PT"}-${sh.no}`, { h: 4.2, bold: true });
  lab(x0 + 97, 17.2, "REV");
  sh.text(x0 + 97, 11.8, meta.rev || "A", { h: 4.2, bold: true });
  lab(x0 + 142, 17.2, "PREPARED WITH");
  sh.text(x0 + 142, 12.6, `Pontoon ${meta.version || ""}`.trim(), { h: 2.2 });
  // revision block above the title block
  sh.rect(x0, y1, x1, y1 + 14, "S-TITLE");
  sh.line(x0, y1 + 7, x1, y1 + 7, "S-TITLE"); sh.line(x0 + 14, y1, x0 + 14, y1 + 14, "S-TITLE"); sh.line(x0 + 40, y1, x0 + 40, y1 + 14, "S-TITLE");
  sh.text(x0 + 2, y1 + 9.5, "REV", { h: 1.8, bold: true }); sh.text(x0 + 16, y1 + 9.5, "DATE", { h: 1.8, bold: true }); sh.text(x0 + 42, y1 + 9.5, "DESCRIPTION", { h: 1.8, bold: true });
  sh.text(x0 + 2, y1 + 2.5, meta.rev || "A", { h: 2 }); sh.text(x0 + 16, y1 + 2.5, meta.date, { h: 2 });
  sh.text(x0 + 42, y1 + 2.5, clip(meta.revText || (meta.status === "For construction" ? "Issued for construction" : "Preliminary issue for review"), 146, 2), { h: 2 });
  // grid reference ticks round the border
  for (let i = 1; i < 8; i++) { const x = 20 + (i * 811) / 8; sh.line(x, 584, x, 587, "S-TITLE"); sh.line(x, 10, x, 7, "S-TITLE"); }
  for (let i = 0; i < 8; i++) { const x = 20 + ((i + 0.5) * 811) / 8; sh.text(x, 588, String(i + 1), { h: 2, al: "c" }); sh.text(x, 4.5, String(i + 1), { h: 2, al: "c" }); }
  for (let i = 0; i < 6; i++) { const y = 10 + ((i + 0.5) * 574) / 6; sh.text(16, y, "FEDCBA"[i], { h: 2, al: "c", va: "m" }); sh.text(835, y, "FEDCBA"[i], { h: 2, al: "c", va: "m" }); }
}

function clip(t, w, h, bold) {
  let s = String(t);
  while (s.length > 3 && textWidth(s, h, bold) > w) s = s.slice(0, -2);
  return s === String(t) ? s : s + "…";
}

/** Notes block: a heading and numbered notes, top-down from (x, y) inside a width w. Returns the y below. */
function notes(sh, x, y, w, heading, items, { h = 2.2 } = {}) {
  sh.text(x, y - 3.2, heading.toUpperCase(), { h: 3, bold: true });
  y -= 7;
  items.forEach((t, i) => {
    sh.text(x, y - h, `${i + 1}.`, { h });
    y = sh.para(x + 6, y, t, w - 6, { h, gap: 1.55 }) - 1.2;
  });
  return y;
}

// ------------------------------------------------------------------ shared design facts

/** The pile actually designed: the catalogue size chosen (r.piles.size) over the project's inputs. */
export function pileParams(r) {
  const pp = r.project.piles, ps = r.piles.ps || {}, size = r.piles.size || {};
  const t = ps.kind;
  if (t === "steel") return { kind: t, d: +(size.d ?? pp.d), t: +(size.t ?? pp.t), grade: pp.grade || "G350" };
  if (t === "concrete") return { kind: t, ...pp.concrete, ...size };
  if (t === "timber") return { kind: t, ...pp.timber, ...size };
  if (t === "cfst") return { kind: t, ...(pp.cfst || {}), ...size };
  if (t === "frp") return { kind: t, ...(pp.frp || {}), ...size };
  if (t === "hpile") return { kind: t, ...(pp.h || {}), ...size, s: ps.h?.s };
  return { kind: t };
}

const MOOR_NAMES = { piles: "guide piles", chains: "chain moorings", elastic: "elastic mooring lines", arms: "fixed arms to the quay wall" };

function facts(r) {
  const p = r.project, lay = r.layout, mt = r.piles.type || "piles";
  const geo = layoutGeometry(r, "HAT");
  const items = geo.items;
  const walk = r.floats.walkway, fin = r.floats.finger;
  const conc = p.type === "concrete" || p.type === "attenuator";
  const mesh = conc ? meshFor(+p.section.mesh || 252) : null;
  const fk = fin?.sec?.parts?.kind;
  const fingerConc = lay.fingers !== false && (fk === "concrete" || fk === "attenuator");
  const fingerMesh = fingerConc ? meshFor(+(p.finger?.mesh ?? p.section.mesh) || 252) : null;
  const piles = items.filter((i) => i.kind === "pile").map((it, k) => ({ ...it, mark: `P${k + 1}` }));
  const anchors = items.filter((i) => i.kind === "anchor").map((it, k) => ({ ...it, mark: `A${k + 1}` }));
  const arms = items.filter((i) => i.kind === "arm").map((it, k) => ({ ...it, mark: `R${k + 1}` }));
  const lines = items.filter((i) => i.kind === "chain" || i.kind === "line");
  // the first run of walkway: where the dimensions, the elevation and section A-A are taken
  const first = items.filter((i) => i.kind === "walkway" && /^(Walkway W|Arm 1 W|Run 1 W)/.test(i.name));
  const along = first[0]?.along || "x";
  const A = (x, y) => (along === "x" ? x : y), Cc = (x, y) => (along === "x" ? y : x);
  const run = {
    mods: first, along,
    a0: Math.min(...first.map((m) => (along === "x" ? m.x0 : m.y0))), a1: Math.max(...first.map((m) => (along === "x" ? m.x1 : m.y1))),
    c: first.length ? (along === "x" ? (first[0].y0 + first[0].y1) / 2 : (first[0].x0 + first[0].x1) / 2) : 0,
    A, C: Cc,
  };
  return { p, lay, mt, chains: mt === "chains", geo, items, walk, fin, conc, mesh, fingerConc, fingerMesh, piles, anchors, arms, lines, run, pile: pileParams(r) };
}

// ------------------------------------------------------------------ PT-000 cover

function cover(r, F, meta, list) {
  const sh = new Sheet("000", "Cover sheet, drawing list and general notes");
  const p = r.project, lay = F.lay, v = r.vessel;
  const use = USES[p.design?.use] ? p.design.use : "marina";
  const berthWord = lay.ports ? "jet-ski ports" : lay.alongside ? "alongside berths" : "berths";
  sh.text(30, 560, (p.name || "Pontoon").toUpperCase(), { h: 9, bold: true });
  sh.text(30, 548, `${r.kindName} pontoon${lay.arms > 1 ? "s" : ""} · ${USES[use].name.toLowerCase()} · ${lay.berths} ${lay.accessible ? "accessible " : ""}${berthWord} for ${f(v.L, 1)} m ${v.pwc ? "personal watercraft" : v.motor ? "motor boats" : "yachts"} · ${MOOR_NAMES[F.mt]}${F.mt === "piles" ? ` (${r.piles.ps.desc})` : ""}`, { h: 3.6 });
  const fails = r.checks.filter((c) => !c.pass);
  sh.text(30, 540, `Designed to AS 3962:2020 and AS/NZS 1170 · ${r.pass ? "every design check passes" : `${fails.length} design check${fails.length > 1 ? "s do" : " does"} not pass (${fails.slice(0, 3).map((c) => c.name).join("; ")}): see the calculation report`}`, { h: 3, L: r.pass ? "S-TEXT" : "S-REBAR" });
  sh.text(30, 524, "DRAWING LIST", { h: 3.5, bold: true });
  sh.table(30, 518, [{ h: "DRAWING No.", w: 32, al: "l" }, { h: "TITLE", w: 150, al: "l" }, { h: "REV", w: 14 }],
    list.map((s) => [`${meta.prefix || "PT"}-${s.no}`, s.title.toUpperCase(), meta.rev || "A"]), { rowH: 6 });
  const L = r.levels, s = p.site, dl = deckLive(p);
  const crit = [
    ["Design standard", "AS 3962:2020 Marina design"],
    ["Loads / actions", "AS/NZS 1170.0, 1170.1, 1170.2, AS 1170.4"],
    ["Use", `${USES[use].name}${USES[use].src && use !== "marina" ? ` (${clip(USES[use].src, 90, 2)})` : ""}`],
    ["Design working life", `${f(s.life)} years (AS 3962 Cl 4.16; AS 4997 ${p.design.category || "small"} category)`],
    ["Importance level", `${s.importance} (AS/NZS 1170.0)`],
    ["Wind", `Region ${s.region}${Number.isFinite(r.wind?.V) ? ` · V = ${f(r.wind.V, 1)} m/s` : ""}`],
    ["Design vessel", `${f(v.L, 1)} m ${v.pwc ? "PWC" : v.motor ? "motor" : "yacht"}, beam ${f(v.beam, 2)} m, displacement ${f(v.disp, 2)} t`],
    ["Tides", `HAT +${f(+s.HAT, 2)} · LAT ${rlTxt(+s.LAT)} · SLR +${f(+s.slr, 2)} · surge +${f(+s.surge, 2)} m`],
    ["Design water levels", `HAT + SLR ${rlTxt(L.HAT)} · LAT ${rlTxt(L.LAT)} · storm ${rlTxt(L.MAX)} m CD`],
    ["Seabed / scour", `${rlTxt(+s.seabed)} m CD · scour allowance ${f(+s.scour, 2)} m`],
    ["Waves / current", `Hs ${f(+s.Hs, 2)} m, Tp ${f(+s.Tp, 1)} s · current ${f(+s.current, 2)} m/s`],
    ["Deck live load", `${f(dl.udl, 1)} kPa or ${f(dl.point, 1)} kN (${clip(dl.src, 80, 2)})`],
    ["Earthquake", p.seismic.on ? `Z = ${p.seismic.Z}, site class ${p.seismic.site} (AS 1170.4)` : "Not considered"],
  ];
  sh.text(250, 524, "DESIGN CRITERIA", { h: 3.5, bold: true });
  sh.table(250, 518, [{ h: "ITEM", w: 42, al: "l" }, { h: "VALUE", w: 140, al: "l" }], crit, { rowH: 6 });
  const mat = materialNotes(r, F);
  const gen = [
    "Read these drawings with the calculation report produced by the same Pontoon project. Do not scale from the drawings.",
    "All dimensions are in millimetres and all levels in metres to Chart Datum (CD) unless noted. The setting-out origin (0, 0) and the x and y axes are shown on PT-100.",
    ...mat,
    "Durability: AS 3962 Section 6 and AS 4997; exposure tidal / splash. Covers, corrosion allowances and coatings as noted.",
    "Gangway slope, widths, handrails and kerbs to AS 3962 Cl 3.6, Tables 3.4 and 3.5.",
    "The contractor shall confirm all levels, the seabed survey and existing services before fabrication.",
    "Pontoon units, floats and proprietary items may be supplied to the supplier's design, provided they meet the freeboard, stability and strength in the calculation report.",
  ];
  notes(sh, 30, 330, 395, "General notes", gen, { h: 2.1 });
  keyPlan(sh, r, F, [450, 90, 825, 300]);
  frame(sh, r, meta, list.length);
  return sh;
}

function materialNotes(r, F) {
  const p = r.project, s = p.section, mat = [];
  if (F.conc) mat.push(`Concrete pontoon shells: f'c ${s.fc} MPa, ${s.density || 24.5} kN/m³, polystyrene (EPS) core. Mesh ${F.mesh.name} (${F.mesh.area} mm²/m, ${+s.mesh || 252} mm²/m designed) top and bottom, ${s.meshCover || 30} mm cover.`);
  if (p.type === "framed") mat.push(`Framed pontoons: ${s.frame || "aluminium"} frame (${{ aluminium: "6061-T6, AS/NZS 1664.1", steel: "C350L0 to AS/NZS 1163, hot-dip galvanised to AS/NZS 4680", timber: `hardwood ${s.timberGrade || "F17"}, AS 1720.1` }[s.frame || "aluminium"]}), ${s.deck || "timber"} deck, rotomoulded HDPE floats with EPS fill.`);
  if (p.type === "modular") mat.push("Modular pontoons: interlocking HDPE cubes 500 × 500 mm with the supplier's pins and accessories; confirm the build-up with the supplier.");
  if (p.type === "steel") mat.push(s.form === "tubes" ? `Steel tube pontoons: Grade 350 CHS floats (AS/NZS 1163), ${s.corrosion ?? 1} mm corrosion allowance, sealed and pressure tested; ${s.deck || "timber"} deck on steel cross beams.` : `Steel box pontoons: Grade ${s.grade || 350} plate (AS/NZS 3678), fully welded watertight, ${s.corrosion ?? 1} mm corrosion allowance, ${s.fill === "eps" ? "EPS filled" : "air filled with watertight bulkheads"}; coat to AS/NZS 2312.`);
  if (F.mt === "piles") {
    const k = F.pile.kind, ps = r.piles.ps;
    mat.push({
      steel: `Steel guide piles: ${ps.desc}. Corrosion allowance ${f(ps.loss, 1)} mm in the design; coating ${+p.piles.coating ? `${p.piles.coating} years` : "not relied on"}.`,
      concrete: `Precast concrete guide piles: ${ps.desc}. Reinforcement D500N to AS/NZS 4671.`,
      timber: `Timber guide piles: ${ps.desc}, preservative treated H6 to AS 1604.1.`,
      hpile: `Steel H-piles: ${ps.desc}. Corrosion allowance ${f(ps.loss, 1)} mm in the design.`,
      cfst: `Concrete-filled steel tube piles: ${ps.desc}. Corrosion allowance ${f(ps.loss, 1)} mm on the tube.`,
      frp: `FRP composite piles: ${ps.desc}, to the manufacturer's certified properties.`,
    }[k] || ps.desc);
    mat.push("Pile toe levels are the design minimum. Drive to the toe shown and confirm by driving records; notify the engineer of refusal above it.");
  } else if (F.mt === "chains") mat.push(`Mooring chain: studless grade R3, Ø${r.piles.d} mm (${f(r.piles.dEnd, 1)} mm at end of life), MBL ${f(r.piles.mbl, 0)} kN; ${anchorWord(r.piles.block?.kind)} anchors.`);
  else if (F.mt === "elastic") mat.push(`Elastic mooring lines: ${r.piles.count} × ${r.piles.F} kN rated elastomeric units per line (rated ${f(r.piles.Fr, 0)} kN), Ø${r.piles.chainD} riser chain and ${anchorWord(r.piles.block?.kind)} anchors.`);
  else if (F.mt === "arms") mat.push(`Mooring arms: CHS ${f(r.piles.d, 1)} × ${f(r.piles.t, 1)} Grade 350, hot-dip galvanised, pinned to the pontoon and the quay wall (pins Ø${r.piles.pin?.d}).`);
  mat.push(`Bolts and rods: ${r.connections?.joint?.rod?.name || "stainless A4-70"}. Steel fittings C350L0 / G350, hot-dip galvanised to AS/NZS 4680. Welding to AS/NZS 1554.1 SP (steel) and AS/NZS 1665 (aluminium, 5356 filler).`);
  return mat;
}
const anchorWord = (k) => ({ block: "concrete block", screw: "screw", drag: "drag embedment" }[k] || "concrete block");

function keyPlan(sh, r, F, box) {
  const ext = F.geo.extent;
  const V = view(sh, box, { x0: ext.x0, x1: ext.x1, y0: ext.y0, y1: ext.y1 }, { title: "Key plan" });
  for (const it of F.items) {
    if (it.kind === "walkway" || it.kind === "finger") V.rect(it.x0, it.y0, it.x1, it.y1, "S-PONT");
    else if (it.kind === "gangway") gangwayPlan(V, it);
    else if (it.kind === "pile") V.circle(it.x, it.y, it.D / 2, "S-PILE", { fill: true });
    else if (it.kind === "quay") V.rect(it.x0, it.y0, it.x1, it.y1, "S-CONC");
  }
}

function gangwayPlan(V, it, cross = false) {
  const ux = it.ux ?? 1, uy = it.uy ?? 0, run = it.run ?? (it.x1 - it.x0);
  const xs = it.xEnd ?? it.x1, ys = it.yEnd ?? it.y, x0 = xs - ux * run, y0 = ys - uy * run;
  const nx = -uy * it.w / 2, ny = ux * it.w / 2;
  const pts = [[x0 + nx, y0 + ny], [xs + nx, ys + ny], [xs - nx, ys - ny], [x0 - nx, y0 - ny]];
  V.poly(pts, "S-GANG", { closed: true });
  if (cross) V.line(pts[0][0], pts[0][1], pts[2][0], pts[2][1], "S-GANG").line(pts[1][0], pts[1][1], pts[3][0], pts[3][1], "S-GANG");
  return { x0, y0, x1: xs, y1: ys };
}

/** A boat in plan: hull outline about its centre, length along rot. */
function boatPlan(V, it) {
  const rot = it.rot ?? (it.dir < 0 ? -Math.PI / 2 : Math.PI / 2), c = Math.cos(rot), s = Math.sin(rot);
  const hl = it.L / 2, hb = it.B / 2;
  const loc = it.jetski ? [[-hl, -hb], [hl * 0.6, -hb], [hl, 0], [hl * 0.6, hb], [-hl, hb]] : [[-hl, -hb], [hl * 0.45, -hb], [hl, 0], [hl * 0.45, hb], [-hl, hb]];
  V.poly(loc.map(([a, b]) => [it.xc + a * c - b * s, it.yc + a * s + b * c]), "S-BOAT", { closed: true });
}

// ------------------------------------------------------------------ PT-100 general arrangement

function gaPlan(r, F, meta, total) {
  const sh = new Sheet("100", "General arrangement plan");
  const ext = F.geo.extent, lay = F.lay, R = F.run;
  // chain anchors can be a long way out: plan the pontoons and show the anchors on the key plan if they do not fit
  const V = view(sh, [30, 90, 625, 575], { x0: ext.x0 - 4, x1: ext.x1 + 4, y0: ext.y0 - 4, y1: ext.y1 + 4 }, { title: "General arrangement plan" });
  const k = V.k;
  for (const it of F.items) {
    if (it.kind === "walkway" || it.kind === "finger") {
      V.rect(it.x0, it.y0, it.x1, it.y1, "S-PONT");
      if (it.landing) V.text((it.x0 + it.x1) / 2, (it.y0 + it.y1) / 2, "LANDING", { h: 1.8, al: "c", va: "m" });
    } else if (it.kind === "boat") {
      boatPlan(V, it);
      V.text(it.xc, it.yc, it.name.replace(/^(Berth|Port) /, ""), { h: 1.8, al: "c", va: "m", L: "S-BOAT" });
    } else if (it.kind === "pile") {
      if (it.section?.kind === "hpile") { const w = it.section.width / 2, b = it.D / 2; V.rect(it.x - b, it.y - w, it.x + b, it.y + w, "S-PILE"); }
      else if (it.square) V.rect(it.x - it.D / 2, it.y - it.D / 2, it.x + it.D / 2, it.y + it.D / 2, "S-PILE", { fill: true });
      else V.circle(it.x, it.y, it.D / 2, "S-PILE", { fill: true });
    } else if (it.kind === "guide") V.rect(it.x0, it.y0, it.x1, it.y1, "S-STEEL");
    else if (it.kind === "chain") V.poly(it.pts.map(([x, y]) => [x, y]), "S-CHAIN");
    else if (it.kind === "line") { V.poly(it.pts.map(([x, y]) => [x, y]), "S-STEEL"); V.poly(it.riser.map(([x, y]) => [x, y]), "S-CHAIN"); }
    else if (it.kind === "anchor") {
      if (it.anchorKind === "screw") V.circle(it.x, it.y, Math.max(0.3, it.side / 2), "S-CHAIN");
      else V.rect(it.x - it.side / 2, it.y - it.side / 2, it.x + it.side / 2, it.y + it.side / 2, it.anchorKind === "drag" ? "S-CHAIN" : "S-CONC");
    } else if (it.kind === "arm") V.line(it.p0[0], it.p0[1], it.p1[0], it.p1[1], "S-STEEL");
    else if (it.kind === "quay") V.rect(it.x0, it.y0, it.x1, it.y1, "S-CONC").hatch(rect4(it.x0, it.y0, it.x1, it.y1), { L: "S-CONC", gap: 1.5 });
    else if (it.kind === "gangway") {
      const g = gangwayPlan(V, it, true);
      V.leader((g.x0 + g.x1) / 2, (g.y0 + g.y1) / 2 + it.w / 2, -10, 14, [`GANGWAY ${f(it.length, 1)} m, ${f0(it.w * 1000)} CLEAR (PT-400)`, `SHORE LANDING RL ${rlTxt(it.z0)}`]);
    }
  }
  for (const pl of F.piles) V.text(pl.x, pl.y + Math.max(pl.D, pl.section?.width || 0) / 2 + 0.4, pl.mark, { h: 1.8, al: "c", L: "S-PILE" });
  for (const a of F.anchors) V.text(a.x, a.y + a.side / 2 + 0.4, a.mark, { h: 1.8, al: "c", L: "S-CHAIN" });
  for (const a of F.arms) V.text((a.p0[0] + a.p1[0]) / 2, (a.p0[1] + a.p1[1]) / 2 + 0.3, a.mark, { h: 1.6, al: "c", L: "S-STEEL" });
  // ---- dimensions on the first run, in its own (along, across) frame
  const P = (a, c) => (R.along === "x" ? [a, c] : [c, a]);
  const D = (a1, c1, a2, c2, off, t) => { const [x1, y1] = P(a1, c1), [x2, y2] = P(a2, c2); V.dim(x1, y1, x2, y2, R.along === "x" ? off : -off, t); };
  const wb = lay.walkW / 2, c0 = R.c, fl = lay.fingers ? lay.fingerL : 0;
  const cBot = c0 - wb - (lay.sides === 2 ? fl : 0), cTop = c0 + wb + fl;
  const mods = [...R.mods].sort((a, b) => R.A(a.x0, a.y0) - R.A(b.x0, b.y0));
  for (const m of mods) { const a = R.A(m.x0, m.y0); D(a, cBot, a + lay.moduleL - 0.05, cBot, -8, f0((lay.moduleL - 0.05) * 1000)); }
  D(R.a0, cBot, R.a1, cBot, -16, `${f0((R.a1 - R.a0) * 1000)} (${mods.length} MODULES)`);
  D(R.a1, c0 - wb, R.a1, c0 + wb, -6, f0(lay.walkW * 1000));
  const fingers = F.items.filter((i) => i.kind === "finger" && i.arm === 0 && R.C((i.x0 + i.x1) / 2, (i.y0 + i.y1) / 2) > c0).sort((a, b) => R.A(a.x0, a.y0) - R.A(b.x0, b.y0));
  if (fingers.length > 1) {
    const fa = fingers[0], fb = fingers[1], a0 = R.A(fa.x0, fa.y0), a1 = R.A(fa.x1, fa.y1), b0 = R.A(fb.x0, fb.y0);
    D(a0, cTop, a1, cTop, 6, f0((a1 - a0) * 1000));
    D(a1, cTop, b0, cTop, 6, `${f0((b0 - a1) * 1000)} ${lay.ports ? "PORT GAP" : "BERTH"}`);
    D(a1, c0 + wb, a1, cTop, -6, f0(lay.fingerL * 1000));
  } else if (lay.alongside) {
    const boats = F.items.filter((i) => i.kind === "boat" && i.arm === 0).sort((a, b) => R.A(a.xc, a.yc) - R.A(b.xc, b.yc));
    if (boats.length) { const a = R.A(boats[0].xc, boats[0].yc); D(a - lay.berthLen / 2, c0 + wb + r.vessel.beam + 0.6, a + lay.berthLen / 2, c0 + wb + r.vessel.beam + 0.6, 6, `${f0(lay.berthLen * 1000)} BERTH`); }
  }
  const runPiles = F.piles.filter((q) => Math.abs(R.C(q.x, q.y) - c0) < wb + 2.5 && R.A(q.x, q.y) >= R.a0 - 0.1 && R.A(q.x, q.y) <= R.a1 + 0.1).sort((a, b) => R.A(a.x, a.y) - R.A(b.x, b.y));
  if (runPiles.length > 1) {
    const a = runPiles[0], b = runPiles[1];
    D(R.A(a.x, a.y), cBot, R.A(b.x, b.y), cBot, -24, `${f0((R.A(b.x, b.y) - R.A(a.x, a.y)) * 1000)} PILE CTRS, STAGGERED`);
  }
  if ((lay.shape === "comb" || lay.shape === "U") && lay.arms > 1) {
    const ys = [0, 1].map((i) => (i - (lay.arms - 1) / 2) * lay.armSpacing);
    V.dim(lay.walkLen * 0.5, ys[0], lay.walkLen * 0.5, ys[1], 6, `${f0(lay.armSpacing * 1000)} ARM CTRS · FAIRWAY ${f(lay.fairway, 1)} m`);
  }
  const extra = F.items.filter((i) => i.kind === "walkway" && /^(Spine|Head)/.test(i.name));
  if (extra.length) {
    const ys0 = Math.min(...extra.map((i) => i.y0)), ys1 = Math.max(...extra.map((i) => i.y1)), xs = Math.min(...extra.map((i) => i.x0));
    V.dim(xs, ys0, xs, ys1, 10, `${f0((ys1 - ys0) * 1000)} ${lay.spine ? "SPINE" : "HEAD"}`);
  }
  // section A-A across the first run, at its first pile or mooring point
  const sa = runPiles.length ? R.A(runPiles[0].x, runPiles[0].y) : R.a0 + Math.min(lay.moduleL / 2, (R.a1 - R.a0) / 2);
  const [qx1, qy1] = P(sa, cTop + 2), [qx2, qy2] = P(sa, cBot - 2);
  V.line(qx1, qy1, qx2, qy2, "S-CENTRE");
  const e1 = V.P(qx1, qy1), e2 = V.P(qx2, qy2);
  sectionFlag(sh, e1[0], e1[1], "A", "101", R.along === "x" ? 1 : 1, R.along); sectionFlag(sh, e2[0], e2[1], "A", "101", -1, R.along);
  // setting-out origin
  const o = V.P(0, 0);
  sh.line(o[0], o[1], o[0] + 14, o[1], "S-CENTRE").arrow(o[0] + 14, o[1], 0, "S-CENTRE", 2).text(o[0] + 15.5, o[1], "x", { h: 2.4, va: "m", L: "S-CENTRE" });
  sh.line(o[0], o[1], o[0], o[1] + 14, "S-CENTRE").arrow(o[0], o[1] + 14, Math.PI / 2, "S-CENTRE", 2).text(o[0], o[1] + 15.5, "y", { h: 2.4, al: "c", L: "S-CENTRE" });
  sh.circle(o[0], o[1], 1.2, "S-CENTRE").text(o[0] + 2, o[1] - 3.5, "(0, 0)", { h: 1.8, L: "S-CENTRE" });
  let y = notes(sh, 645, 575, 180, "Notes", [
    `Setting out: x, y in metres from the origin shown. ${F.mt === "piles" ? "Pile" : F.mt === "arms" ? "Arm" : "Anchor"} coordinates are scheduled on PT-300.`,
    `Walkway ${f0(lay.walkW * 1000)} wide in ${lay.moduleL} m modules: ${lay.totalModules} modules${lay.fingers && !lay.alongside ? `, ${lay.totalFingers} ${lay.ports ? "ports" : "fingers"} ${f0(lay.fingerW * 1000)} × ${f0(lay.fingerL * 1000)}` : ""}.`,
    lay.alongside ? `Berths: ${lay.berths} alongside berths ${f0(lay.berthLen * 1000)} long for ${f(r.vessel.L, 1)} m vessels.` : lay.ports ? `${lay.berths} drive-on jet-ski ports.` : `Berths: ${lay.berths} single berths ${f0(lay.berthW * 1000)} wide (AS 3962 Table 3.2) for ${f(r.vessel.L, 1)} m boats.`,
    F.mt === "piles" ? `Guide piles: ${r.piles.total} No. ${r.piles.ps.desc}, at ${f(+r.project.piles.spacing, 1)} m centres.` : F.mt === "arms" ? `Moorings: ${F.arms.length} arms pinned to the quay wall.` : `Moorings: ${F.anchors.length} ${F.mt === "chains" ? "chains" : "elastic lines"} to ${anchorWord(r.piles.block?.kind)} anchors, crossed in pairs at ${f(+r.project.mooring.spacing || r.piles.spacing, 1)} m.`,
    lay.fairway !== null && lay.fairway !== undefined ? `Fairway between arms ${f(lay.fairway, 2)} m ≥ 1.5 L = ${f(lay.fairwayNeed, 2)} m (AS 3962 Cl 3.4).` : `Layout: ${(SHAPE_WORDS[lay.shape] || lay.shape)}.`,
    "Boats are shown dashed, for clearance only.",
  ]);
  y -= 4;
  sh.text(645, y - 3, "LEGEND", { h: 3, bold: true });
  y -= 10;
  const leg = [["S-PONT", "Pontoon module / finger"], ["S-PILE", "Guide pile"], ["S-STEEL", "Steelwork, guide frame, arm, elastic line"], ["S-GANG", "Gangway"], ["S-BOAT", "Design vessel (clearance)"], ["S-CHAIN", "Chain, riser, anchor"], ["S-CONC", "Concrete: anchor block, quay wall"], ["S-CENTRE", "Setting-out line"]];
  for (const [L, t] of leg) { sh.line(648, y + 1, 662, y + 1, L); sh.text(666, y, t, { h: 2.2 }); y -= 6; }
  frame(sh, r, meta, total);
  return sh;
}
const SHAPE_WORDS = { single: "one straight arm", L: "an arm with a landward walkway", T: "an arm with a T-head", comb: "arms off a spine walkway", U: "two arms joined by a head", custom: "runs as drawn" };

function sectionFlag(sh, x, y, letter, sheetNo, dir, along = "x") {
  // the flag sits beyond the cut line's end, the arrow points the way the section looks (along the run)
  const ox = along === "x" ? 0 : dir * 6, oy = along === "x" ? dir * 6 : 0;
  const cx = x + ox, cy = y + oy;
  sh.circle(cx, cy, 4, "S-TITLE");
  sh.line(cx - 4, cy, cx + 4, cy, "S-TITLE");
  sh.text(cx, cy + 1, letter, { h: 2.4, al: "c", bold: true });
  sh.text(cx, cy - 1, sheetNo, { h: 1.6, al: "c", va: "t" });
  const ang = along === "x" ? 0 : Math.PI / 2;
  sh.arrow(cx + 8 * Math.cos(ang), cy + 8 * Math.sin(ang), ang, "S-TITLE", 2.5);
}

// ------------------------------------------------------------------ PT-101 elevation and cross-section

function elevations(r, F, meta, total) {
  const sh = new Sheet("101", "Elevation and cross-section");
  const lay = F.lay, L = r.levels, bed = +r.project.site.seabed, R = F.run, mt = F.mt;
  const P = r.piles, pl = mt === "piles";
  const top = pl ? P.pileTop : Math.max(L.MAX + 1.5, ...F.items.filter((i) => i.kind === "quay").map((q) => q.z1));
  const toe = pl ? P.toe : bed - 1.5;
  const gw = F.items.find((i) => i.kind === "gangway");
  const ga = [R.A(gw.xEnd - gw.ux * gw.run, gw.yEnd - gw.uy * gw.run), R.A(gw.xEnd, gw.yEnd)];
  const amin = Math.min(...ga, R.a0) - 2, amax = R.a1 + 2;
  // ---- elevation along the first run
  const V = view(sh, [30, 330, 830, 575], { x0: amin - 3, x1: amax + 3, y0: toe - 1.5, y1: top + 2.5 }, { title: `Elevation along the ${R.mods[0]?.name.startsWith("Run") ? "first run" : "arm"} (at HAT + SLR)` });
  waterAndBed(V, amin - 2, amax + 2, L, bed, +r.project.site.scour, { right: true });
  const near = (c) => c < R.c;
  for (const it of F.items) {
    if (it.kind === "walkway") {
      const mine = R.mods.includes(it);
      const ca = R.C((it.x0 + it.x1) / 2, (it.y0 + it.y1) / 2);
      if (mine) V.rect(R.A(it.x0, it.y0), it.z0, R.A(it.x1, it.y1), it.z1, "S-PONT");
      else if (it.along !== R.along && Math.abs(ca - R.c) < lay.walkW + 0.5 + (lay.spine ? lay.spine.len : 0)) V.rect(R.A(it.x0, it.y0), it.z0, R.A(it.x1, it.y1), it.z1, "S-PONT-HID");
    } else if (it.kind === "pile" && Math.abs(R.C(it.x, it.y) - R.c) < lay.walkW + 2 && near(R.C(it.x, it.y))) {
      const a = R.A(it.x, it.y), w = (it.section?.kind === "hpile" ? (R.along === "x" ? it.D : it.section.width) : it.D) / 2;
      V.rect(a - w, it.toe, a + w, it.top, "S-PILE");
    } else if (it.kind === "quay" && Math.abs(R.C((it.x0 + it.x1) / 2, (it.y0 + it.y1) / 2) - R.c) < 8) {
      V.rect(R.A(it.x0, it.y0), it.z0, R.A(it.x1, it.y1), it.z1, "S-PONT-HID");
    }
  }
  V.line(ga[0], gw.z0, ga[1], gw.z1, "S-GANG");
  const sgn = ga[1] >= ga[0] ? -1 : 1, ab = ga[0];
  V.line(ab, gw.z0 - 0.15, ab + sgn * 1.5, gw.z0 - 0.15, "S-PONT").line(ab + sgn * 1.5, gw.z0 - 0.15, ab + sgn * 1.5, gw.z0 - 1.2, "S-PONT");
  V.level(ab + sgn * 0.8, gw.z0, "SHORE LANDING", gw.z0, { right: sgn > 0 });
  V.leader((ga[0] + ga[1]) / 2, (gw.z0 + gw.z1) / 2, 0, 18, [`GANGWAY ${f(gw.length, 1)} m (PT-400)`]);
  if (pl) {
    const q = F.piles.find((x) => Math.abs(R.C(x.x, x.y) - R.c) < lay.walkW + 2 && near(R.C(x.x, x.y)));
    if (q) {
      const a = R.A(q.x, q.y);
      V.level(a + q.D / 2 + 0.3, q.top, "PILE TOP", q.top);
      V.level(a + q.D / 2 + 0.3, q.toe, "PILE TOE", q.toe);
      V.text(a, q.toe - 0.6, q.mark, { h: 2, al: "c", va: "t", L: "S-PILE" });
    }
  } else V.text((R.a0 + R.a1) / 2, bed - 0.8, `${MOOR_NAMES[mt].toUpperCase()} NOT SHOWN IN ELEVATION: SEE SECTION A-A AND PT-300`, { h: 2, al: "c", va: "t", L: "S-CHAIN" });
  const deck = R.mods[0] || F.items.find((i) => i.kind === "walkway");
  V.level(R.a0 + 0.3 * (R.a1 - R.a0), deck.z1, "DECK AT HAT", deck.z1);
  V.dim(R.a0, deck.z1, R.a1, deck.z1, 16, `${f0((R.a1 - R.a0) * 1000)} (${R.mods.length} × ${f0(lay.moduleL * 1000)})`);

  // ---- section A-A across the run
  const sec = F.walk.sec, Tw = F.walk.ini.T, Tf = F.fin.ini.T;
  const fl = lay.fingers && !lay.alongside ? lay.fingerL : 0, wb = lay.walkW / 2, two = lay.sides === 2;
  let cmin = -(wb + (two ? fl : 0) + 2), cmax = wb + Math.max(fl, lay.alongside ? r.vessel.beam + 0.6 : 0) + 2;
  // moorings in the section: the line or arm items starting near the section's first mooring point
  const sAt = F.piles.length ? null : null;
  let mitems = [];
  if (mt === "chains" || mt === "elastic") {
    const first = F.lines[0];
    if (first) {
      const [x0, y0] = first.pts[0], a0 = R.A(x0, y0);
      mitems = F.items.filter((i) => (i.kind === "chain" || i.kind === "line") && Math.abs(R.A(i.pts[0][0], i.pts[0][1]) - a0) < 0.01);
    }
    cmin = Math.min(cmin, -wb - 12); cmax = Math.max(cmax, wb + 12);
  } else if (mt === "arms") {
    const a0 = F.arms.length ? R.A(F.arms[0].p0[0], F.arms[0].p0[1]) : 0;
    mitems = F.arms.filter((a) => Math.abs(R.A(a.p0[0], a.p0[1]) - a0) < 0.01).slice(0, 1);
    const q = F.items.find((i) => i.kind === "quay");
    if (q) { const qc = [R.C(q.x0, q.y0), R.C(q.x1, q.y1)].map((c) => c - R.c); cmin = Math.min(cmin, ...qc.map((c) => c - 1.5)); cmax = Math.max(cmax, ...qc.map((c) => c + 1.5)); mitems.push(q); }
  }
  const V2 = view(sh, [30, 90, 625, 320], { x0: cmin - 1, x1: cmax + 1, y0: toe - 1, y1: top + 2 }, { title: "Section A-A across the walkway" });
  waterAndBed(V2, cmin - 0.5, cmax + 0.5, L, bed, +r.project.site.scour, { right: false });
  const zw0 = L.HAT - Tw, zf0 = L.HAT - Tf;
  V2.rect(-wb, zw0, wb, zw0 + sec.deck, "S-PONT").hatch(rect4(-wb, zw0, wb, zw0 + sec.deck), { L: "S-CONC", gap: 2.5 });
  if (fl) {
    V2.rect(wb, zf0, wb + fl, zf0 + F.fin.sec.deck, "S-PONT-HID");
    if (two) V2.rect(-wb - fl, zf0, -wb, zf0 + F.fin.sec.deck, "S-PONT-HID");
    V2.dim(wb, zf0 + F.fin.sec.deck, wb + fl, zf0 + F.fin.sec.deck, 8, f0(fl * 1000));
  }
  const bB = r.vessel.beam, bT = r.vessel.hullDraft || 0.3, by = wb + (lay.alongside ? 0.3 : 0.6);
  V2.poly([[by, L.HAT + 1.0], [by, L.HAT - bT * 0.6], [by + bB * 0.25, L.HAT - bT], [by + bB * 0.75, L.HAT - bT], [by + bB, L.HAT - bT * 0.6], [by + bB, L.HAT + 1.0]], "S-BOAT");
  V2.text(by + bB / 2, L.HAT + 1.3, "DESIGN VESSEL", { h: 1.8, al: "c", L: "S-BOAT" });
  if (pl) {
    const D = P.ps.D, gap = r.guides ? r.guides.gap : 0.05, deep = P.ps.kind === "hpile" ? P.ps.width : D, off = wb + deep / 2 + gap + 0.05;
    V2.rect(-off - deep / 2, P.toe, -off + deep / 2, P.pileTop, "S-PILE");
    V2.level(-off - deep / 2 - 0.2, P.pileTop, "PILE TOP", P.pileTop, { right: false });
    V2.level(-off - deep / 2 - 0.2, P.toe, "PILE TOE", P.toe, { right: false });
    V2.dim(-off - deep / 2, P.toe, -off + deep / 2, P.toe, -6, f0(deep * 1000));
  } else {
    const clipc = (pts) => clipPoly(pts.map(([x, y, z]) => [R.C(x, y) - R.c, z]), cmin - 0.5, cmax + 0.5);
    for (const it of mitems) {
      if (it.kind === "chain") V2.poly(clipc(it.pts), "S-CHAIN");
      else if (it.kind === "line") { V2.poly(clipc(it.pts), "S-STEEL"); V2.poly(clipc(it.riser), "S-CHAIN"); }
      else if (it.kind === "arm") { V2.line(R.C(it.p0[0], it.p0[1]) - R.c, it.p0[2], R.C(it.p1[0], it.p1[1]) - R.c, it.p1[2], "S-STEEL"); V2.circle(R.C(it.p0[0], it.p0[1]) - R.c, it.p0[2], 0.05, "S-STEEL"); V2.circle(R.C(it.p1[0], it.p1[1]) - R.c, it.p1[2], 0.05, "S-STEEL"); V2.level(R.C(it.p1[0], it.p1[1]) - R.c, it.p1[2], "HINGE", it.p1[2], { right: false }); }
      else if (it.kind === "quay") { const c0 = R.C(it.x0, it.y0) - R.c, c1 = R.C(it.x1, it.y1) - R.c; V2.rect(Math.min(c0, c1), it.z0, Math.max(c0, c1), it.z1, "S-CONC").hatch(rect4(Math.min(c0, c1), it.z0, Math.max(c0, c1), it.z1), { gap: 2 }); V2.text((c0 + c1) / 2, it.z1 + 0.3, "QUAY WALL", { h: 1.8, al: "c" }); }
    }
    const anc = F.anchors.filter((a) => mitems.some((m) => m.pts && Math.hypot(m.pts.at(-1)[0] - a.x, m.pts.at(-1)[1] - a.y) < 0.01 || (m.riser && Math.hypot(m.riser.at(-1)[0] - a.x, m.riser.at(-1)[1] - a.y) < 0.01)));
    for (const a of anc) { const c = R.C(a.x, a.y) - R.c; if (c > cmin && c < cmax) V2.rect(c - a.side / 2, bed, c + a.side / 2, bed + (a.anchorKind === "block" || !a.anchorKind ? a.side : 0.3), "S-CONC"); }
    if (mt !== "arms") V2.text(cmax - 0.5, bed + 0.5, "TO THE ANCHORS, PT-300", { h: 1.8, al: "r", L: "S-CHAIN" });
  }
  V2.dim(-wb, zw0 + sec.deck, wb, zw0 + sec.deck, 8, f0(lay.walkW * 1000));
  V2.dim(wb, L.HAT, wb, zw0 + sec.deck, -4, `${f0(F.walk.freeboardDL * 1000)} FB`);
  notes(sh, 645, 318, 180, "Notes", [
    `Pontoons shown at HAT + SLR (${rlTxt(L.HAT)}). They rise and fall with the tide between LAT (${rlTxt(L.LAT)}) and the storm level (${rlTxt(L.MAX)}).`,
    `Dead-load freeboard: walkway ${f0(F.walk.freeboardDL * 1000)} mm${fl ? `, ${lay.ports ? "port" : "finger"} ${f0(F.fin.freeboardDL * 1000)} mm` : ""} (AS 3962 Cl 4.13).`,
    pl ? `Pile top ${rlTxt(P.pileTop)} keeps the guide at least 0.5 m below the top on the storm crest (AS 3962 Cl 4.14). Toe ${rlTxt(P.toe)}: ${f(P.Lreq, 1)} m into the scoured bed.` : `${cap1(MOOR_NAMES[mt])}: details on PT-300.`,
    fl ? "Fingers beyond the section are shown hidden." : "Boats lie alongside the walkway.",
  ]);
  frame(sh, r, meta, total);
  return sh;
}
const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** Clip a polyline to xmin ≤ x ≤ xmax. */
function clipPoly(pts, xmin, xmax) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], inside = p[0] >= xmin && p[0] <= xmax;
    if (i) {
      const q = pts[i - 1], qin = q[0] >= xmin && q[0] <= xmax;
      if (inside !== qin) { const xb = p[0] > xmax || q[0] > xmax ? xmax : xmin, t = (xb - q[0]) / (p[0] - q[0]); out.push([xb, q[1] + t * (p[1] - q[1])]); }
    }
    if (inside) out.push(p);
  }
  return out;
}

const rect4 = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

function waterAndBed(V, x0, x1, L, bed, scour, { right = true } = {}) {
  const lv = (z, name, o) => { V.line(x0, z, x1, z, "S-WATER"); V.level(right ? x1 - o / V.k : x0 + o / V.k, z, name, z, { right }); };
  // storm and HAT labels side by side when the two levels are close on paper
  const close = Math.abs(L.MAX - L.HAT) * V.k < 9;
  lv(L.MAX, "STORM", close ? 10 : 42); lv(L.HAT, "HAT + SLR", close ? 50 : 42); lv(L.LAT, "LAT", 42);
  V.line(x0, bed, x1, bed, "S-SEABED");
  V.hatch([[x0, bed], [x1, bed], [x1, bed - 0.35], [x0, bed - 0.35]], { L: "S-SEABED", gap: 2.5, ang: 45 });
  V.level(right ? x1 - 12 / V.k : x0 + 12 / V.k, bed, "SEABED", bed, { right });
  if (scour > 0) { V.line(x0, bed - scour, x1, bed - scour, "S-PONT-HID"); V.text(right ? x1 - 1 : x0 + 1, bed - scour - 0.15, `SCOUR ALLOWANCE ${f0(scour * 1000)}`, { h: 1.6, al: right ? "r" : "l", va: "t" }); }
}

// ------------------------------------------------------------------ PT-200 pontoon sections

function drawSection(sh, r, F, box, el, title, isFinger) {
  const p = r.project, sec = el.sec, q = sec.parts, B = sec.B, D = sec.deck;
  const V = view(sh, box, { x0: -B / 2 - 1.0, x1: B / 2 + 0.9, y0: -0.45, y1: D + 0.35 }, { title });
  const T = el.ini.T, s = isFinger ? { ...p.section, ...(p.finger || {}) } : p.section;
  V.line(-B / 2 - 0.8, T, B / 2 + 0.6, T, "S-WATER");
  V.text(-B / 2 - 0.8, T + 0.1 + 3 / V.k, "DEAD-LOAD", { h: 1.8, L: "S-WATER" }).text(-B / 2 - 0.8, T + 0.1, "WATERLINE", { h: 1.8, L: "S-WATER" });
  const kind = q.kind;
  if (kind === "concrete" || kind === "attenuator") {
    const { tw, td, tb, voidB, voidD } = q;
    const ballast = kind === "attenuator" ? +s.ballast || 0 : 0;
    V.rect(-B / 2, 0, B / 2, D, "S-PONT");
    V.rect(-voidB / 2, tb, voidB / 2, tb + voidD, "S-PONT");
    for (const pts of [rect4(-B / 2, D - td, B / 2, D), rect4(-B / 2, 0, B / 2, tb), rect4(-B / 2, tb, -voidB / 2, D - td), rect4(voidB / 2, tb, B / 2, D - td)]) V.hatch(pts, { gap: 1.2 });
    V.hatch(rect4(-voidB / 2, tb, voidB / 2, tb + voidD), { L: "S-EPS", ang: -45, gap: 4 });
    V.text(0, tb + voidD / 2, "EPS CORE", { h: 2.4, al: "c", va: "m" });
    if (ballast > 0) V.line(-B / 2, tb - ballast, B / 2, tb - ballast, "S-PONT-HID");
    const mesh = isFinger ? F.fingerMesh : F.mesh, cov = (+s.meshCover || 30) / 1000, md = mesh.d / 1000;
    const zt = D - cov - md / 2, zb = cov + md / 2;
    V.line(-B / 2 + cov, zt, B / 2 - cov, zt, "S-REBAR").line(-B / 2 + cov, zb, B / 2 - cov, zb, "S-REBAR");
    const ww = Math.min(tw / 2, cov);
    V.line(-B / 2 + ww, zb, -B / 2 + ww, zt, "S-REBAR").line(B / 2 - ww, zb, B / 2 - ww, zt, "S-REBAR");
    const nb = Math.max(2, Math.round((B - 2 * cov) / (mesh.pitch / 1000)));
    for (let i = 0; i <= nb; i++) { const y = -B / 2 + cov + ((B - 2 * cov) * i) / nb; V.circle(y, zt - md, md / 2, "S-REBAR", { fill: true }); V.circle(y, zb + md, md / 2, "S-REBAR", { fill: true }); }
    V.leader(-B / 4, zt, -14, 0.25 * V.k + 10, [`${mesh.name} MESH TOP (${mesh.area} mm²/m)`, `${f0(cov * 1000)} COVER`]);
    V.leader(B / 4, zb, 14, -(0.2 * V.k + 8), [`${mesh.name} MESH BOTTOM, ${f0(cov * 1000)} COVER`, "WRAPPED ROUND THE WALLS, LAPPED PER AS 3600 Cl 13.2.3"]);
    V.dim(-B / 2, D, B / 2, D, 10, f0(B * 1000));
    V.dim(B / 2, 0, B / 2, D, -10, f0(D * 1000));
    V.dim(B / 2, D - td, B / 2, D, -18, f0(td * 1000));
    V.dim(B / 2, 0, B / 2, tb, -18, f0(tb * 1000));
    V.dim(-B / 2, tb + voidD * 0.3, -voidB / 2, tb + voidD * 0.3, -1, f0(tw * 1000), { ext: false });
    V.dim(-B / 2, 0, -B / 2, T, 10, f0(T * 1000));
    if (ballast > 0) V.leader(0, tb - ballast / 2, 10, -12, [`CONCRETE BALLAST ${f0(ballast * 1000)} IN THE BASE`]);
    V.text(-B / 2, -0.32, `f'c ${s.fc} MPa · ${s.density || 24.5} kN/m³ · freeboard ${f0((D - T) * 1000)}`, { h: 2 });
  } else if (kind === "framed") {
    const { fh, fw, nf, frameH, deckT, gap } = q;
    const fr = r.frames && (isFinger ? r.frames.finger : r.frames.walkway);
    for (let i = 0; i < nf; i++) {
      const y0 = nf === 1 ? -fw / 2 : -B / 2 + i * (fw + gap);
      V.rect(y0, 0, y0 + fw, fh, "S-PONT").hatch(rect4(y0, 0, y0 + fw, fh), { L: "S-EPS", ang: -45, gap: 4 });
    }
    V.leader(nf === 1 ? 0 : -B / 2 + fw / 2, fh * 0.25, 10, -(fh * 0.25 * V.k + 10), [`HDPE FLOAT ${f0(fw * 1000)} W × ${f0(fh * 1000)} H, EPS FILLED`, `${nf} ACROSS, UNDER ${f0((+s.cover || 0.95) * 100)} % OF THE LENGTH`]);
    if (fr) {
      const [sh0, sb, st] = fr.stringer, H0 = sh0 / 1000, Bs = sb / 1000;
      for (const y of [-B / 2, B / 2 - Bs]) {
        V.rect(y, fh, y + Bs, fh + H0, "S-STEEL");
        if (st) V.rect(y + st / 1000, fh + st / 1000, y + Bs - st / 1000, fh + H0 - st / 1000, "S-STEEL");
      }
      const Jh = fr.joist[0] / 1000;
      V.rect(-B / 2 + Bs, fh + H0 - Jh, B / 2 - Bs, fh + H0, "S-PONT-HID");
      V.rect(-B / 2, fh + H0, B / 2, fh + H0 + deckT, "S-PONT");
      V.leader(-B / 2 + Bs / 2, fh + H0 / 2, -14, 8, [`STRINGER ${fr.stringerDesc.toUpperCase()}`, `${fr.joined.toUpperCase()} JOINTS`]);
      V.leader(0, fh + H0 - Jh / 2, 10, -14, [`JOIST ${fr.joistDesc.toUpperCase()} @ ${f0(fr.spacing * 1000)} CTRS`]);
      V.leader(B / 4, fh + H0 + deckT, 12, 10, [`${(s.deck || "timber").toUpperCase()} DECK ${f0(deckT * 1000)}`]);
      V.dim(B / 2, fh, B / 2, fh + H0, -10, f0(sh0));
    } else {
      V.rect(-B / 2, fh, B / 2, fh + frameH, "S-STEEL");
      V.rect(-B / 2, fh + frameH, B / 2, fh + frameH + deckT, "S-PONT");
      V.text(0, fh + frameH / 2, `${(s.frame || "aluminium").toUpperCase()} FRAME ${f0(frameH * 1000)} DEEP`, { h: 1.8, al: "c", va: "m" });
    }
    V.dim(-B / 2, D, B / 2, D, 10, f0(B * 1000));
    V.dim(B / 2, 0, B / 2, D, -18, f0(D * 1000));
    V.dim(B / 2, 0, B / 2, fh, -10, f0(fh * 1000));
    V.dim(-B / 2, 0, -B / 2, T, 10, f0(T * 1000));
  } else if (kind === "modular") {
    const { side, layers, cube, ballast } = q, n = Math.max(1, Math.round(B / side));
    for (let k = 0; k < layers; k++) for (let i = 0; i < n; i++) { const y = -B / 2 + i * side; V.rect(y, k * cube, y + side, (k + 1) * cube, "S-PONT"); }
    if (ballast > 0) V.hatch(rect4(-B / 2, 0, B / 2, Math.min(0.1, cube / 4)), { gap: 1.2 });
    V.leader(-B / 2 + side / 2, cube / 2, -14, -10, [`HDPE CUBE ${f0(side * 1000)} × ${f0(side * 1000)} × ${f0(cube * 1000)}`, `${layers} LAYER${layers > 1 ? "S" : ""}${ballast > 0 ? `, BALLAST ${f(ballast, 1)} kPa LOW IN THE CUBES` : ""}`]);
    V.dim(-B / 2, D, B / 2, D, 10, `${f0(B * 1000)} (${n} CUBES)`);
    V.dim(B / 2, 0, B / 2, D, -10, f0(D * 1000));
    V.dim(-B / 2, 0, -B / 2, T, 10, f0(T * 1000));
  } else if (kind === "steel" && q.form === "box") {
    const { td, tb, ts } = q;
    V.rect(-B / 2, 0, B / 2, D, "S-STEEL").rect(-B / 2 + ts, tb, B / 2 - ts, D - td, "S-STEEL");
    if (q.fill === "eps") { V.hatch(rect4(-B / 2 + ts, tb, B / 2 - ts, D - td), { L: "S-EPS", ang: -45, gap: 4 }); V.text(0, D / 2, "EPS FILL", { h: 2.2, al: "c", va: "m" }); }
    const st = r.struct?.[isFinger ? "finger" : "walkway"]?.steel?.stiffener, sp = (+s.stiffener || 600) / 1000;
    if (st) {
      const n = Math.max(1, Math.floor((B - 2 * ts) / sp));
      for (let i = 1; i <= n; i++) { const y = -B / 2 + ts + i * ((B - 2 * ts) / (n + 1)); V.rect(y - st.t / 2000, D - td - st.h / 1000, y + st.t / 2000, D - td, "S-STEEL"); }
      V.leader(-B / 2 + ts + (B - 2 * ts) / (n + 1), D - td - st.h / 1000, -12, -10, [`DECK STIFFENERS FB ${st.h} × ${st.t} @ ${f0(sp * 1000)}`, `TRANSVERSE FRAMES @ ${f0((+s.frames || 1.5) * 1000)}`]);
    }
    V.leader(B / 4, D, 10, 10, [`DECK PLATE ${f(td * 1000, 0)} mm`]);
    V.leader(B / 4, 0, 10, -10, [`BOTTOM PLATE ${f(tb * 1000, 0)} mm`]);
    V.leader(B / 2, D * 0.4, 10, -4, [`SIDE PLATE ${f(ts * 1000, 0)} mm`, `GRADE ${s.grade || 350}, +${s.corrosion ?? 1} mm CORROSION ALLOWANCE IN THESE`]);
    V.dim(-B / 2, D, B / 2, D, 18, f0(B * 1000));
    V.dim(-B / 2, 0, -B / 2, D, 18, f0(D * 1000));
    V.dim(-B / 2, 0, -B / 2, T, 10, f0(T * 1000));
  } else if (kind === "steel") {
    const { nt, Dt, tt, ys, frameH, deckT } = q;
    for (const y of ys) { V.circle(y, Dt / 2, Dt / 2, "S-STEEL").circle(y, Dt / 2, Dt / 2 - tt, "S-STEEL"); V.line(y, -0.05, y, Dt + 0.05, "S-CENTRE"); }
    const cb = r.struct?.[isFinger ? "finger" : "walkway"]?.steel?.crossBeam;
    V.rect(-B / 2, Dt, B / 2, Dt + frameH, "S-STEEL");
    V.rect(-B / 2, Dt + frameH, B / 2, Dt + frameH + deckT, "S-PONT");
    V.leader(ys[0], Dt / 2 + Dt / 2 * 0.7, -12, 10, [`${nt} × CHS Ø${f0(Dt * 1000)} × ${f(tt * 1000, 0)} FLOATS`, `+${s.corrosion ?? 1} mm CORROSION ALLOWANCE`]);
    if (cb) V.leader(0, Dt + frameH / 2, 10, 12, [`CROSS BEAMS ${cb.r.desc.toUpperCase()} @ ${f0(cb.sp * 1000)}`]);
    V.leader(B / 3, Dt + frameH + deckT, 10, 8, [`${(q.deckType || "timber").toUpperCase()} DECK ${f0(deckT * 1000)}`]);
    if (ys.length > 1) V.dim(ys[0], 0, ys[ys.length - 1], 0, -8, f0((ys[ys.length - 1] - ys[0]) * 1000));
    V.dim(-B / 2, D, B / 2, D, 10, f0(B * 1000));
    V.dim(B / 2, 0, B / 2, D, -10, f0(D * 1000));
    V.dim(-B / 2, 0, -B / 2, T, 10, f0(T * 1000));
  }
  return V;
}

function pontoonSheet(r, F, meta, total) {
  const sh = new Sheet("200", "Pontoon sections and module plan");
  const p = r.project, lay = F.lay, R = F.run;
  const showFinger = lay.fingers && !lay.alongside;
  drawSection(sh, r, F, showFinger ? [30, 330, 330, 575] : [30, 330, 630, 575], F.walk, `Section: ${(F.walk.name || "walkway").toLowerCase()}`, false);
  if (showFinger) drawSection(sh, r, F, [340, 330, 630, 575], F.fin, `Section: ${lay.ports ? "jet-ski port" : "finger"}`, true);
  // module plan in the run's own frame: a along, c across
  const C = r.connections, Lm = lay.moduleL, B = lay.walkW, fl = showFinger ? lay.fingerL * 0.35 : 0;
  const V = view(sh, [30, 90, 630, 320], { x0: -1.5, x1: Lm + 1.5, y0: -B / 2 - fl - 1, y1: B / 2 + fl + 1 }, { title: "Typical walkway module plan" });
  V.rect(0, -B / 2, Lm - 0.05, B / 2, "S-PONT");
  V.line(-1.2, 0, Lm + 1.2, 0, "S-CENTRE");
  const m0 = R.mods[0];
  if (m0 && showFinger) {
    const a0 = Math.min(R.A(m0.x0, m0.y0), R.A(m0.x1, m0.y1)), a1 = Math.max(R.A(m0.x0, m0.y0), R.A(m0.x1, m0.y1));
    const fing = F.items.filter((i) => i.kind === "finger" && i.arm === 0).map((i) => {
      const fa0 = Math.min(R.A(i.x0, i.y0), R.A(i.x1, i.y1)), fa1 = Math.max(R.A(i.x0, i.y0), R.A(i.x1, i.y1));
      const cc = R.C((i.x0 + i.x1) / 2, (i.y0 + i.y1) / 2) - R.c;
      return { a0: fa0 - a0, a1: fa1 - a0, up: cc > 0 };
    }).filter((x) => x.a0 >= -0.01 && x.a1 <= a1 - a0 + 0.01);
    for (const fi of fing) {
      const yA = fi.up ? B / 2 : -B / 2, yB = yA + (fi.up ? fl : -fl);
      V.poly([[fi.a0, yA], [fi.a0, yB], [fi.a1, yB], [fi.a1, yA]], "S-PONT");
      V.line(fi.a0 - 0.1, yB, fi.a1 + 0.1, yB, "S-CENTRE");
    }
    if (fing.length) V.leader((fing[0].a0 + fing[0].a1) / 2, fing[0].up ? B / 2 + fl * 0.5 : -B / 2 - fl * 0.5, -12, 8, ["FINGER ROOT, SEE PT-500"]);
  }
  if (C) {
    const j = C.joint;
    for (let kk = 0; kk < 2 * j.perSide; kk++) {
      const side = kk < j.perSide ? -1 : 1, idx = kk % j.perSide, y = side * (j.z / 2 - idx * 0.15);
      V.line(Lm - 0.35, y, Lm + 0.3, y, "S-STEEL").circle(Lm - 0.35, y, 0.03, "S-STEEL").circle(Lm + 0.3, y, 0.03, "S-STEEL");
    }
    V.leader(Lm, j.z / 2, 18, 10, [`${2 * j.perSide} × M${j.rod.d} ${j.rod.grade} JOINT RODS`, `${f0(j.z * 1000)} LEVER ARM, SEE PT-500`]);
  }
  if (F.conc) V.text(Lm / 2, 0.15, `${F.mesh.name} TOP AND BOTTOM THROUGHOUT`, { h: 2, al: "c", L: "S-REBAR" });
  if (p.type === "steel" && p.section.form !== "tubes") for (let x = +p.section.frames || 1.5; x < Lm - 0.1; x += +p.section.frames || 1.5) V.line(x, -B / 2, x, B / 2, "S-PONT-HID");
  V.dim(0, -B / 2, Lm - 0.05, -B / 2, -12, f0((Lm - 0.05) * 1000));
  V.dim(0, -B / 2, 0, B / 2, 10, f0(B * 1000));
  const nts = [];
  if (F.conc) nts.push(
    `Concrete f'c ${p.section.fc} MPa, 10 mm maximum aggregate, dense low-permeability marine mix; cure 7 days moist.`,
    `Mesh ${F.mesh.name} (${F.mesh.area} mm²/m; ${+p.section.mesh || 252} mm²/m in the strain-compatibility design) top and bottom, continuous round the walls. Cover ${p.section.meshCover || 30} mm is below the AS 3600 Table 4.10.3.2 value for exposure C2: use galvanised or stainless mesh (AS 4997 Section 6).`,
    "EPS core: closed-cell marine-grade expanded polystyrene, 20 kg/m³ minimum, fully encased.",
    `Cast in: joint-rod ducts, pile guide anchors, cleat and fender inserts. Superimposed dead load allowed ${p.section.sdl} kPa.`);
  if (p.type === "framed") nts.push(
    `Frame ${p.section.frame || "aluminium"}, ${r.frames?.walkway?.joined || "welded"} joints${(p.section.frame || "aluminium") === "aluminium" ? "; 5356 filler, heat-affected-zone strengths used in the design" : p.section.frame === "steel" ? "; hot-dip galvanised after fabrication" : "; galvanised bolts"}.`,
    `Floats: rotomoulded UV-stabilised HDPE, EPS filled, ${f0(F.walk.sec.parts.fw * 1000)} × ${f0(F.walk.sec.parts.fh * 1000)} mm under ${f0((+p.section.cover || 0.95) * 100)} % of the length.`);
  if (p.type === "modular") nts.push("Cubes, pins and edge accessories to the supplier's system; check the freeboard on the water before fit-out.");
  if (p.type === "steel") nts.push(
    p.section.form === "tubes" ? `Tubes sealed with end caps and ring stiffeners, pressure tested; cross beams at 1.5 m.` : `Fully welded watertight box, Grade ${p.section.grade || 350} plate; transverse frames at ${f0((+p.section.frames || 1.5) * 1000)} mm (shown hidden); stiffeners at ${p.section.stiffener || 600} mm.`,
    `Corrosion allowance ${p.section.corrosion ?? 1} mm on every plate in the design; coat to AS/NZS 2312 and fit anodes.`);
  nts.push(`Draft and freeboard at dead load: walkway ${f0(F.walk.ini.T * 1000)} / ${f0(F.walk.freeboardDL * 1000)} mm${showFinger ? `; ${lay.ports ? "port" : "finger"} ${f0(F.fin.ini.T * 1000)} / ${f0(F.fin.freeboardDL * 1000)} mm` : ""}.`);
  notes(sh, 645, 575, 180, "Notes", nts);
  frame(sh, r, meta, total);
  return sh;
}

// ------------------------------------------------------------------ PT-300 piles

function pileSheet(r, F, meta, total) {
  const sh = new Sheet("300", "Guide piles: details and schedule");
  const P = r.piles, ps = P.ps, L = r.levels, bed = +r.project.site.seabed, p = r.project;
  const D = ps.kind === "hpile" ? ps.width : ps.D, deck = L.MAX - F.walk.ini.T + F.walk.sec.deck;
  const V = view(sh, [30, 90, 300, 575], { x0: -6, x1: 6, y0: P.toe - 1.2, y1: P.pileTop + 1.2 }, { title: "Typical guide pile" });
  waterAndBed(V, -5.8, 5.8, L, bed, +p.site.scour, { right: true });
  V.rect(-D / 2, P.toe, D / 2, P.pileTop, "S-PILE");
  if (ps.kind === "cfst") V.hatch(rect4(-D / 2, P.toe, D / 2, P.pileTop), { L: "S-CONC", gap: 2.5 });
  V.line(0, P.toe - 0.5, 0, P.pileTop + 0.5, "S-CENTRE");
  V.level(-D / 2 - 0.2, P.pileTop, "TOP", P.pileTop, { right: false });
  V.level(-D / 2 - 0.2, P.toe, "TOE", P.toe, { right: false });
  V.dim(-D / 2, P.ground, -D / 2, P.toe, 14, `${f0(P.Lreq * 1000)} EMBEDMENT`);
  V.dim(-D / 2, P.toe, -D / 2, P.pileTop, 26, `${f0((P.pileTop - P.toe) * 1000)} PILE LENGTH`);
  V.dim(-D / 2, deck, -D / 2, P.pileTop, 14, f0((P.pileTop - deck) * 1000));
  V.rect(D / 2 + 0.05, deck - 0.35, D / 2 + 1.2, deck, "S-PONT-HID");
  V.text(D / 2 + 0.1, deck + 0.1, "DECK, STORM LEVEL", { h: 1.6 });
  V.dim(-D / 2, P.toe, D / 2, P.toe, -8, f0(D * 1000));
  const V2 = view(sh, [310, 380, 630, 575], { x0: -D / 2 - 0.15, x1: D / 2 + 0.15, y0: -D / 2 - 0.15, y1: D / 2 + 0.15 }, { title: "Pile section" });
  pileSection(V2, r, F);
  const cols = [{ h: "MARK", w: 14 }, { h: "x m", w: 18 }, { h: "y m", w: 18 }, { h: "TOP RL", w: 20 }, { h: "SEABED RL", w: 22 }, { h: "TOE RL", w: 20 }, { h: "LENGTH", w: 20 }];
  const rows = F.piles.map((q) => [q.mark, f(q.x, 3), f(q.y, 3), rlTxt(q.top), rlTxt(+q.bed), rlTxt(q.toe), f(q.top - q.toe, 2)]);
  sh.text(310, 366, "PILE SCHEDULE", { h: 3.5, bold: true });
  splitTable(sh, 310, 360, cols, rows, { maxY: 92, colGap: 4, maxX: 640 });
  const pm = F.pile, soil = p.piles.soil;
  notes(sh, 645, 575, 180, "Notes", [
    `Pile: ${ps.desc}.`,
    ps.kind === "steel" || ps.kind === "cfst" || ps.kind === "hpile" ? `Corrosion allowance ${f(ps.loss, 1)} mm over ${p.site.life} years, already taken off in the design capacity φM = ${f(ps.phiM, 0)} kN·m.` : ps.kind === "concrete" ? `φMu = ${f(ps.phiM, 0)} kN·m, φVu = ${f(ps.phiV, 0)} kN (AS 3600). Check handling and pitching stresses with the precaster.` : ps.kind === "frp" ? `φM = ${f(ps.phiM, 0)} kN·m with the manufacturer's strengths${pm.Ff ? ` (Ff ${pm.Ff} MPa)` : ""}; protect the head from UV.` : `φM = ${f(ps.phiM, 0)} kN·m (AS 1720.1). Treat cut tops with preservative and fit a cap.`,
    `Design actions (${P.gov.combo.name}): H* = ${f(P.gov.H, 1)} kN at the guide, M* = ${f(P.gov.Mmax, 0)} kN·m, head deflection ${f0(P.gov.resp.delta * 1000)} mm.`,
    `Ground: ${soil.type}${soil.type === "sand" ? `, φ' ${soil.phi}°` : soil.type === "rock" ? `, UCS ${soil.ucs} MPa` : `, su ${soil.su} kPa`}${+soil.n > 1 ? ` over ${soil.n - 1} further layer${soil.n > 2 ? "s" : ""}` : ""}; φg = ${f(P.phiG, 2)} (AS 2159). Confirm with the site investigation.`,
    `Scour allowance ${f0(+p.site.scour * 1000)} mm below the seabed included in the embedment.`,
    "Drive to the toe level as a minimum and record sets; notify the engineer of early refusal.",
    "Pile guide frame: PT-500.",
  ]);
  frame(sh, r, meta, total);
  return sh;
}

function pileSection(V, r, F) {
  const ps = r.piles.ps, pm = F.pile, D = ps.D;
  if (ps.kind === "steel" || ps.kind === "cfst" || ps.kind === "frp") {
    const t = +pm.t / 1000;
    V.circle(0, 0, D / 2, "S-PILE").circle(0, 0, D / 2 - t, "S-PILE");
    if (ps.kind === "cfst" || (ps.kind === "frp" && ps.fill)) { V.hatch(arcPts(0, 0, D / 2 - t, 0, 360, 48), { gap: 2 }); }
    const l1 = ps.kind === "frp" ? `FRP TUBE Ø${f0(D * 1000)} × ${f(+pm.t, 1)}` : `CHS ${f0(D * 1000)} × ${f(+pm.t, 1)} ${pm.grade || "G350"}`;
    const l2 = ps.kind === "cfst" ? `CONCRETE FILL f'c ${pm.fc || 40} MPa, CORROSION ${f(ps.loss, 1)} mm` : ps.kind === "frp" ? (ps.fill ? `CONCRETE FILL f'c ${pm.fc || 40} MPa` : "HOLLOW") : `CORROSION ALLOWANCE ${f(ps.loss, 1)} mm`;
    V.leader(D / 2 * 0.7071, D / 2 * 0.7071, 14, 12, [l1, l2]);
    V.dim(-D / 2, -D / 2 - 0.03, D / 2, -D / 2 - 0.03, -6, f0(D * 1000));
  } else if (ps.kind === "hpile") {
    const s = ps.h?.s || {}, d = (s.d || 300) / 1000, bf = (s.bf || 300) / 1000, tf = (s.tf || 15) / 1000, tw = (s.tw || 10) / 1000;
    V.poly([[-bf / 2, -d / 2], [bf / 2, -d / 2], [bf / 2, -d / 2 + tf], [tw / 2, -d / 2 + tf], [tw / 2, d / 2 - tf], [bf / 2, d / 2 - tf], [bf / 2, d / 2], [-bf / 2, d / 2], [-bf / 2, d / 2 - tf], [-tw / 2, d / 2 - tf], [-tw / 2, -d / 2 + tf], [-bf / 2, -d / 2 + tf]], "S-PILE", { closed: true });
    V.leader(bf / 2, d / 2 - tf / 2, 12, 10, [`${s.name || "UC"} ${ps.desc.includes("Grade") ? ps.desc.split(" ").slice(1, 3).join(" ").toUpperCase() : ""}`.trim(), `CORROSION ALLOWANCE ${f(ps.loss, 1)} mm`]);
    V.dim(-bf / 2, -d / 2, bf / 2, -d / 2, -6, f0(bf * 1000));
    V.dim(bf / 2, -d / 2, bf / 2, d / 2, -6, f0(d * 1000));
  } else if (ps.kind === "concrete") {
    const c = pm, b = +c.b / 1000, cov = +c.cover / 1000, lig = +c.lig / 1000, db = +c.db / 1000, nb = +c.bars;
    const round = c.shape === "round";
    if (round) V.circle(0, 0, b / 2, "S-PILE"); else V.rect(-b / 2, -b / 2, b / 2, b / 2, "S-PILE");
    const rc = cov + lig / 2;
    if (lig > 0) { if (round) V.circle(0, 0, b / 2 - rc, "S-REBAR"); else V.rect(-b / 2 + rc, -b / 2 + rc, b / 2 - rc, b / 2 - rc, "S-REBAR"); }
    const cb = cov + lig + db / 2;
    for (const [bx, by] of barPositions(c)) V.circle(bx, by, db / 2, "S-REBAR", { fill: true });
    V.leader(b / 2 - cb, b / 2 - cb, 14, 10, [`${nb}N${c.db} LONGITUDINAL`, lig > 0 ? `N${c.lig} ${round ? "HELIX" : "TIES"} @ ${c.ligS} CTRS` : "NO TIES"]);
    V.leader(-b / 2, 0, -12, -14, [`COVER ${c.cover} mm`, `f'c ${c.fc} MPa`]);
    V.dim(-b / 2, -b / 2, b / 2, -b / 2, -6, f0(b * 1000));
    if (!round) V.dim(b / 2, -b / 2, b / 2, b / 2, -6, f0(b * 1000));
  } else {
    V.circle(0, 0, D / 2, "S-PILE");
    for (const q of [0.15, 0.3, 0.45]) V.circle(0, 0, D * q, "S-CONC");
    V.leader(D / 2 * 0.7071, D / 2 * 0.7071, 14, 12, [`Ø${f0(D * 1000)} ROUND TIMBER`, `${pm.grade || "F17"}, H6 TREATED`]);
    V.dim(-D / 2, -D / 2 - 0.03, D / 2, -D / 2 - 0.03, -6, f0(D * 1000));
  }
}

/** Bar centres (m) of a precast pile, the same as the IFC model's. */
export function barPositions(c) {
  const b = +c.b / 1000, cov = +c.cover / 1000, lig = +c.lig / 1000, db = +c.db / 1000, nb = +c.bars;
  const cb = cov + lig + db / 2, out = [];
  for (let k = 0; k < nb; k++) {
    if (c.shape === "round") { const a = (2 * Math.PI * k) / nb, R = b / 2 - cb; out.push([R * Math.cos(a), R * Math.sin(a)]); }
    else { const per = Math.max(1, Math.round(nb / 4)), side = Math.floor(k / per) % 4, t = per > 1 ? (k % per) / per : 0, h = b / 2 - cb; const pos = -h + t * 2 * h; out.push([[pos, -h], [h, pos], [-pos, h], [-h, -pos]][side]); }
  }
  return out;
}

function splitTable(sh, x, y, cols, rows, { maxY = 90, colGap = 6, maxX = 830, rowH = 5.2 } = {}) {
  const W = cols.reduce((t, c) => t + c.w, 0), per = Math.max(1, Math.floor((y - maxY - 7) / rowH));
  let i = 0, cx = x;
  while (i < rows.length) {
    if (cx + W > maxX) { sh.text(cx - colGap, maxY - 3, `… and ${rows.length - i} more: full schedule in the CSV export`, { h: 2, al: "r" }); break; }
    sh.table(cx, y, cols, rows.slice(i, i + per), { rowH });
    i += per; cx += W + colGap;
  }
}

// ------------------------------------------------------------------ PT-300 moorings (chains, elastic lines, arms)

function mooringSheet(r, F, meta, total) {
  const mt = F.mt, M = r.piles, bed = +r.project.site.seabed, L = r.levels;
  const sh = new Sheet("300", mt === "arms" ? "Mooring arms: details and schedule" : mt === "elastic" ? "Elastic moorings: details and schedule" : "Chain moorings: details and schedule");
  const T = F.walk.ini.T, B = F.lay.walkW, zf = L.HAT - T, deck = F.walk.sec.deck;
  if (mt === "arms") return armSheet(sh, r, F, meta, total);
  const R = M.radius, side = M.block?.side || 0.5, ak = M.block?.kind || "block";
  const V = view(sh, [30, 360, 615, 575], { x0: -B - 6, x1: R + side + 3, y0: bed - Math.max(2.5, side) - 1, y1: L.MAX + deck + 2 }, { title: `${mt === "chains" ? "Chain" : "Elastic line"} mooring elevation (governing case, true scale)` });
  waterAndBed(V, -B - 5.5, R + side + 2.5, L, bed, 0, { right: false });
  V.rect(-B, zf, 0, zf + deck, "S-PONT");
  if (mt === "chains") {
    const curve = (H) => {
      const a = H / M.w, h = zf - bed, sl = Math.sqrt(h * h + (2 * h * H) / M.w), xs = a * Math.asinh(sl / a);
      const pts = [];
      for (let i = 0; i <= 40; i++) { const u = (i / 40) * xs; pts.push([xs - u, Math.min(zf, bed + a * (Math.cosh(u / a) - 1))]); }
      pts.reverse(); pts.push([R, bed]);
      return pts;
    };
    V.poly(curve(Math.max(0.5, M.gov.H / 4)), "S-PONT-HID");
    V.poly(curve(M.gov.H), "S-CHAIN");
    V.leader(R * 0.4, bed + 0.05, 0, 10, [`STUDLESS CHAIN Ø${M.d} R3, ${f(M.chainLen, 1)} m LONG`, `T* = ${f(M.gov.T, 1)} kN, MBL ${f(M.mbl, 0)} kN`]);
  } else {
    const riser = 0.15, mid = [R * (1 - riser), bed + 0.6];
    V.line(0, zf, mid[0], mid[1], "S-STEEL").line(mid[0], mid[1], R, bed, "S-CHAIN");
    V.leader(R * 0.45, zf + (mid[1] - zf) * 0.45, 0, 16, [`ELASTIC LINE: ${M.count} × ${M.F} kN UNITS, ${f(M.Le, 1)} m`, `RATED ${f(M.Fr, 0)} kN, T* = ${f(M.gov.T, 1)} kN`]);
    V.leader(mid[0] + (R - mid[0]) / 2, bed + 0.3, 6, 10, [`RISER CHAIN Ø${M.chainD}`]);
    V.text(R * 0.25, zf - 0.6, `SLOPE ${f((M.slope * 180) / Math.PI, 1)}°`, { h: 1.8 });
  }
  anchorElevation(V, M, R, bed, side, ak);
  V.dim(0, bed - Math.max(2.5, side) - 0.3, R, bed - Math.max(2.5, side) - 0.3, -6, `${f0(R * 1000)} TO THE ANCHOR`);
  // fittings: padeye and shackle
  const Fi = M.fittings;
  if (Fi?.padeye) {
    const pe = Fi.padeye, Rr = pe.R / 1000, dh = pe.dh / 1000;
    const V2 = view(sh, [30, 90, 330, 350], { x0: -0.3, x1: 0.3, y0: -0.1, y1: 2.4 * Rr + 0.12 }, { title: "Padeye on the pontoon" });
    V2.rect(-0.2, -0.03, 0.2, 0, "S-STEEL");
    V2.poly([[-Rr, 0], [Rr, 0], [Rr, Rr * 1.2], ...arcPts(0, Rr * 1.2, Rr, 0, 180), [-Rr, Rr * 1.2]], "S-STEEL", { closed: true });
    V2.circle(0, Rr * 1.2, dh / 2, "S-STEEL");
    V2.dim(-Rr, Rr * 2.2, Rr, Rr * 2.2, 4, f0(2 * Rr * 1000));
    V2.leader(0, Rr * 1.2 + dh / 2, 14, 10, [`PLATE ${pe.t} G350, HOLE Ø${pe.dh}`, `${pe.weld?.leg ?? "–"} mm FILLET ALL ROUND`, `BASE PLATE, 4 × M${pe.rods?.d ?? "–"} @ ${pe.s ?? "–"}`]);
    if (Fi.nib) V2.text(-0.28, -0.08, `CAST-IN NIB ${Fi.nib.t} mm, PUNCHING CHECKED`, { h: 1.8 });
  } else if (mt === "elastic") lineMakeUp(sh, M, [30, 90, 330, 350]);
  anchorDetail(sh, M, ak, [340, 90, 630, 350]);
  const cols = [{ h: "MARK", w: 14 }, { h: "x m", w: 20 }, { h: "y m", w: 20 }, { h: "BED RL", w: 20 }, { h: mt === "chains" ? "CHAIN" : "LINE", w: 26 }, { h: "ANCHOR", w: 26 }];
  const rows = F.anchors.map((a) => [a.mark, f(a.x, 3), f(a.y, 3), rlTxt(a.z), mt === "chains" ? `Ø${M.d} × ${f(M.chainLen, 1)}` : `${M.count} × ${M.F} kN`, ak === "block" ? `${f0(side * 1000)} CUBE` : ak === "screw" ? `SCREW ${M.anchor?.screw?.count ?? ""}×Ø${f0((M.anchor?.screw?.Dh || 0) * 1000)}` : `DRAG ${f0(M.anchor?.mass || 0)} kg`]);
  sh.text(645, 571.5, "ANCHOR SCHEDULE", { h: 3.5, bold: true });
  splitTable(sh, 645, 566, cols, rows, { maxY: 210, maxX: 831 });
  const sk = Fi?.shackle || M.shackle;
  notes(sh, 645, 206, 180, "Notes", [
    `Two crossed ${mt === "chains" ? "chains" : "lines"} at each of ${M.total} mooring points, ${f((M.angle * 180) / Math.PI, 0)}° to the walkway in plan.`,
    mt === "chains" ? `Chain Ø${M.d} studless R3; ${f(M.dEnd, 1)} mm after corrosion; FOS ≥ 3 on MBL.` : `Elastic units: ${M.count} in parallel per line, ${M.F} kN each, working length ${f(M.Le, 1)} m; rest pre-tension ${f(M.Vrest ?? 0, 1)} kN down at the fairlead.`,
    sk ? `Shackles: bow, WLL ${sk.wll} t, pin Ø${sk.pin}, MBS ${f(sk.mbsEnd ?? sk.mbs, 0)} kN at end of life.` : "Shackles to suit the chain.",
    ak === "block" ? `Anchor blocks ${f0(side * 1000)} cube on the seabed, submerged weight ${f(M.anchor?.Wsub ?? M.block?.Wsub ?? 0, 0)} kN, friction μ ${M.anchor?.mu ?? M.block?.mu ?? 0.5}.` : ak === "screw" ? `Screw anchors installed to the depth shown, torque-monitored; proof load each to the design tension.` : `Drag anchors set by pulling to the design tension before connection.`,
    "Lay anchors to the coordinates shown; tension the lines with the pontoon at LAT.",
  ]);
  frame(sh, r, meta, total);
  return sh;
}

function anchorElevation(V, M, R, bed, side, ak) {
  if (ak === "screw") {
    const S = M.anchor?.screw, depth = S?.z1 ? Math.min(S.z1, 12) : 3;
    V.line(R, bed, R, bed - depth, "S-CHAIN");
    for (let k = 0; k < (S?.count || 1); k++) { const z = bed - depth + k * 0.75; V.line(R - (S?.Dh || 0.25) / 2, z, R + (S?.Dh || 0.25) / 2, z, "S-CHAIN"); }
    V.leader(R, bed - depth / 2, -12, 0, [`SCREW ANCHOR, ${S?.count || 1} HELIX Ø${f0((S?.Dh || 0.25) * 1000)}`, `SHAFT ${M.anchor?.shaft ? `Ø${M.anchor.shaft.d} × ${M.anchor.shaft.t}` : "–"}, TO ${f(depth, 1)} m`]);
  } else if (ak === "drag") {
    V.poly([[R, bed], [R + side, bed - side * 0.35], [R + side * 0.6, bed - side * 0.05]], "S-CHAIN", { closed: true });
    V.leader(R + side / 2, bed - side * 0.2, -12, -6, [`DRAG ANCHOR ${f0(M.anchor?.mass || 0)} kg`]);
  } else {
    V.rect(R, bed, R + side, bed + side, "S-CONC").hatch(rect4(R, bed, R + side, bed + side), { gap: 2 });
    V.leader(R, bed + side, -12, 22, [`ANCHOR BLOCK ${f0(side * 1000)} CUBE ON THE SEABED`, `SUBMERGED WEIGHT ${f(M.anchor?.Wsub ?? M.block?.Wsub ?? 0, 0)} kN`]);
  }
}

function anchorDetail(sh, M, ak, box) {
  const Fi = M.fittings;
  if (ak === "block") {
    const side = M.block.side;
    const V = view(sh, box, { x0: -side * 0.75, x1: side * 0.75, y0: -side * 0.7, y1: side * 0.75 }, { title: "Anchor block with U-bar" });
    V.rect(-side / 2, -side / 2, side / 2, side / 2, "S-CONC").hatch(rect4(-side / 2, -side / 2, side / 2, side / 2), { gap: 3 });
    const ub = Fi?.ubar, db = (ub?.db || 24) / 1000, emb = Math.min(side - 0.15, (ub?.Lsy || 800) / 1000);
    V.poly([[-0.1, side / 2 + 0.15], [-0.1, side / 2 - emb + 0.1], ...arcPts(0, side / 2 - emb + 0.1, 0.1, 180, 360), [0.1, side / 2 + 0.15]], "S-REBAR");
    V.dim(-side / 2, side / 2, side / 2, side / 2, 8, f0(side * 1000));
    V.dim(side / 2, -side / 2, side / 2, side / 2, -8, f0(side * 1000));
    if (ub) V.leader(0.1, side / 2 - emb / 2, 12, 10, [`U-BAR N${ub.db} (Ø${f(ub.dEnd, 1)} AT END OF LIFE)`, `EMBEDDED ${f0(emb * 1000)}, Lsy ${f0(ub.Lsy)} mm`]);
    V.text(0, -side / 2 - 0.1, "CONCRETE f'c 32 MPa, 65 COVER", { h: 1.8, al: "c", va: "t" });
    return;
  }
  const V = view(sh, box, { x0: -0.8, x1: 0.8, y0: -0.8, y1: 0.8 }, { title: ak === "screw" ? "Screw anchor head" : "Drag anchor connection" });
  V.line(0, -0.7, 0, 0.5, ak === "screw" ? "S-STEEL" : "S-CHAIN");
  V.circle(0, 0.6, 0.1, "S-CHAIN");
  V.text(0.2, 0.6, ak === "screw" ? `SHAFT ${M.anchor?.shaft ? `Ø${M.anchor.shaft.d} × ${M.anchor.shaft.t}` : ""}, SHACKLE TO RISER` : `SHACKLE TO ANCHOR CROWN, ${f0(M.anchor?.mass || 0)} kg`, { h: 2, va: "m" });
}

function armSheet(sh, r, F, meta, total) {
  const M = r.piles, L = r.levels, deck = F.walk.sec.deck, T = F.walk.ini.T, Fb = F.walk.freeboardDL, Bw = F.lay.walkW;
  const La = M.La, h = La * Math.cos(M.th), plan = M.plan, cps = Math.cos(M.psi), bed = +r.project.site.seabed;
  const q = F.items.find((i) => i.kind === "quay");
  // the quay hinge is fixed; the pontoon's pin (at deck level, as designed) swings on the arm with the tide
  const Q = 0.1 + plan, zLo = L.LAT + Fb, zHi = L.MAX + Fb;
  const across = (z) => Math.sqrt(Math.max(0, La * La - (z - M.hinge) ** 2)) * cps;
  const V = view(sh, [30, 330, 630, 575], { x0: Q - across(M.hinge) - Bw - 1, x1: Q + 2.2, y0: bed - 0.5, y1: Math.max(q?.z1 || 0, zHi) + 1.5 }, { title: "Mooring arm, elevation across the walkway" });
  waterAndBed(V, Q - across(M.hinge) - Bw - 0.8, Q + 2, L, bed, 0, { right: false });
  for (const [z, Ly, tag] of [[zLo, "S-PONT-HID", "LAT"], [zHi, "S-PONT-HID", "STORM"], [M.hinge, "S-PONT", "MID"]]) {
    const x = Q - across(z);
    V.rect(x - Bw, z - deck, x, z, Ly);
    V.line(x, z, Q, M.hinge, tag === "MID" ? "S-STEEL" : "S-PONT-HID").circle(x, z, 0.06, "S-STEEL");
    if (tag !== "MID") V.text(x - Bw / 2, z + 0.1, `DECK AT ${tag}`, { h: 1.6, al: "c" });
  }
  V.circle(Q, M.hinge, 0.06, "S-STEEL");
  if (q) V.rect(Q, bed, Q + 0.6, q.z1, "S-CONC").hatch(rect4(Q, bed, Q + 0.6, q.z1), { gap: 2 });
  V.level(Q + 0.65, M.hinge, "QUAY HINGE", M.hinge, { right: true });
  V.leader(Q - across(M.hinge) / 2, M.hinge, 0, 14, [`ARM CHS ${f(M.d, 1)} × ${f(M.t, 1)} G350, ${f0(La * 1000)} PIN TO PIN`, `PINS Ø${M.pin?.d ?? "–"} BOTH ENDS, N* ${f(M.gov.N, 1)} kN`]);
  V.dim(Q - across(M.hinge), M.hinge - deck - 0.4, Q, M.hinge - deck - 0.4, -4, `${f0(across(M.hinge) * 1000)} AT MID-TIDE`);
  V.dim(Q - across(zLo), zLo - deck - 0.4, Q, zLo - deck - 0.4, -4, `${f0(across(zLo) * 1000)} AT THE EXTREMES (θ ${f((M.th * 180) / Math.PI, 1)}°)`);
  const V2 = view(sh, [30, 90, 630, 320], { x0: -2.5, x1: 2.5, y0: -0.8, y1: plan + 1 }, { title: "Pair of arms, plan (at the extreme levels, as set out)" });
  const along = h * Math.sin(M.psi);
  V2.rect(-2.4, -0.6, 2.4, 0, "S-PONT");
  for (const k of [1, -1]) V2.line(0, 0.1, k * along, 0.1 + plan, "S-STEEL").circle(k * along, 0.1 + plan, 0.06, "S-STEEL");
  V2.circle(0, 0.1, 0.06, "S-STEEL");
  V2.rect(-2.4, 0.1 + plan, 2.4, 0.1 + plan + 0.6, "S-CONC");
  V2.dim(-along, 0.1 + plan + 0.6, along, 0.1 + plan + 0.6, 6, f0(2 * along * 1000));
  V2.text(0, -0.3, "PONTOON", { h: 2, al: "c", va: "m" });
  V2.text(0, plan + 0.4, "QUAY WALL", { h: 2, al: "c", va: "m" });
  V2.text(along * 0.5 + 0.1, plan * 0.5, `${f((M.psi * 180) / Math.PI, 0)}° IN PLAN`, { h: 1.8 });
  const cols = [{ h: "MARK", w: 14 }, { h: "PONTOON x, y", w: 34 }, { h: "QUAY x, y", w: 34 }, { h: "HINGE RL", w: 20 }];
  sh.text(645, 571.5, "ARM SCHEDULE", { h: 3.5, bold: true });
  splitTable(sh, 645, 566, cols, F.arms.map((a) => [a.mark, `${f(a.p0[0], 2)}, ${f(a.p0[1], 2)}`, `${f(a.p1[0], 2)}, ${f(a.p1[1], 2)}`, rlTxt(a.p1[2])]), { maxY: 240, maxX: 831 });
  notes(sh, 645, 236, 180, "Notes", [
    `Arms CHS ${f(M.d, 1)} × ${f(M.t, 1)} Grade 350, hot-dip galvanised, ${f(M.loss, 1)} mm corrosion allowance in the design.`,
    `Pinned both ends; pins Ø${M.pin?.d} stainless, lugs and clevises to the fittings design. Quay anchors ${M.rods ? `M${M.rods.d} ${M.rods.grade}` : "to suit"}.`,
    `The arms keep the pontoon ${f(plan, 2)} m off the quay and let it rise and fall with the tide: check the arm angle at LAT and at the storm level against the hinge.`,
    "Quay wall shown indicative: confirm its capacity for the arm reactions.",
  ]);
  frame(sh, r, meta, total);
  return sh;
}

/** Elastic line make-up, fairlead to anchor (not to scale). */
function lineMakeUp(sh, M, box) {
  const [x0, y0, x1, y1] = box, y = (y0 + y1) / 2 + 10;
  sh.text(x0 + 2, y0 + 6.5, "ELASTIC LINE MAKE-UP", { h: 3.5, bold: true });
  sh.line(x0 + 2, y0 + 5.2, x0 + 2 + textWidth("ELASTIC LINE MAKE-UP", 3.5, true), y0 + 5.2, "S-TITLE");
  sh.text(x0 + 2, y0 + 0.5, "NOT TO SCALE", { h: 2.2 });
  const parts = [["PADEYE ON THE PONTOON", "S-STEEL"], [`SHACKLE WLL ${M.shackle?.wll ?? "–"} t`, "S-CHAIN"], [`${M.count} × ${M.F} kN ELASTIC UNITS IN PARALLEL, ${f(M.Le, 1)} m`, "S-STEEL"], [`SHACKLE WLL ${M.shackle?.wll ?? "–"} t`, "S-CHAIN"], [`RISER CHAIN Ø${M.chainD}`, "S-CHAIN"], [`${anchorWord(M.anchor?.kind || M.block?.kind).toUpperCase()} ANCHOR`, "S-CONC"]];
  const step = (x1 - x0 - 40) / (parts.length - 1);
  parts.forEach(([t, L], i) => {
    const x = x0 + 20 + i * step;
    if (i) sh.line(x - step + 4, y, x - 4, y, L === "S-CONC" ? "S-CHAIN" : L);
    sh.circle(x, y, 3.5, L);
    sh.text(x, y + (i % 2 ? -8 : 6), t, { h: 1.9, al: "c", va: i % 2 ? "t" : "b" });
  });
}

function arcPts(cx, cy, R, a0, a1, n = 16) {
  return Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
}

// ------------------------------------------------------------------ PT-400 gangway

function gangwaySheet(r, F, meta, total) {
  const sh = new Sheet("400", "Gangway: general arrangement and details");
  const W = r.gangwayDesign, n = W.n, a = W.a, Lg = W.L, w = W.w, clear = F.lay.gangwayW;
  const beam = W.type === "beam";
  const sel = W.sel || {};
  const dep = (s) => (s ? s[0] / 1000 : 0.1);
  const h = beam ? (W.beam?.rail || 1.0) : W.h;
  const V = view(sh, [30, 420, 630, 575], { x0: -1.2, x1: Lg + 1.2, y0: -0.7, y1: h + 0.6 }, { title: beam ? "Beam gangway, side elevation" : "Gangway side truss elevation" });
  if (!beam && W.truss) {
    const tr = W.truss;
    for (const m of tr.mem) {
      const [x1, y1] = tr.nodes[m.i], [x2, y2] = tr.nodes[m.j];
      if (m.g === "top" || m.g === "bottom") { const c = dep(sel.chord) / 2; V.rect(x1, y1 - c, x2, y2 + c, "S-GANG"); }
      else if (m.g === "post") { const c = (sel.post ? sel.post[1] : 75) / 2000; V.rect(x1 - c, y1, x1 + c, y2, "S-GANG"); }
      else V.line(x1, y1, x2, y2, "S-GANG");
    }
  } else {
    const sd = dep(sel.stringer);
    V.rect(0, -sd, Lg, 0, "S-GANG");
    for (let i = 0; i <= n; i++) { const x = Math.min(Lg, i * a), c = (sel.post ? sel.post[1] : 65) / 2000; V.rect(x - c, 0, x + c, h, "S-GANG"); }
    V.rect(0, h - 0.025, Lg, h + 0.025, "S-GANG");
    V.dim(Lg, -sd, Lg, 0, -8, f0(sd * 1000));
  }
  V.dim(0, h, Lg, h, 10, `${f0(Lg * 1000)} OVERALL (${n} ${beam ? "BAYS" : "PANELS"} @ ${f0(a * 1000)})`);
  V.dim(0, 0, a, 0, -8, f0(a * 1000));
  V.dim(Lg, 0, Lg, h, -18, f0(h * 1000));
  const role = (re) => W.members.find((m) => re.test(m.role));
  const lab = (m, pre) => (m ? `${pre} ${m.desc.toUpperCase()}` : null);
  const top = role(/^Top/), bot = role(/^Bottom|^Stringer/), post = role(/^Post/), diag = role(/^Diag/);
  if (top) V.leader(a * 1.5, h, 0, 10, [lab(top, "TOP CHORD / HANDRAIL")]);
  if (bot) V.leader(a * (n - 1.5), beam ? -dep(sel.stringer) : 0, 0, -10, [lab(bot, beam ? "STRINGER" : "BOTTOM CHORD")]);
  if (post) V.leader(a * 3, h * 0.5, -10, 8, [lab(post, "POST")]);
  if (diag) V.leader(a * 2.5, h * 0.5, 10, -8, [lab(diag, "DIAGONAL")]);
  V.text(-0.2, -0.5, "SHORE HINGE", { h: 2, al: "r" });
  V.text(Lg + 0.2, -0.5, "ROLLERS ON THE LANDING PONTOON", { h: 2 });
  // plan
  const V2 = view(sh, [30, 270, 630, 410], { x0: -1.2, x1: Lg + 1.2, y0: -w / 2 - 0.6, y1: w / 2 + 0.6 }, { title: "Gangway plan (deck removed)" });
  const cw = beam ? (sel.stringer ? sel.stringer[1] / 2000 : 0.075) : dep(sel.chord) / 2;
  V2.rect(0, w / 2 - cw, Lg, w / 2 + cw, "S-GANG").rect(0, -w / 2 - cw, Lg, -w / 2 + cw, "S-GANG");
  for (let i = 0; i <= n; i++) { const x = Math.min(Lg, i * a), b2 = (sel.beam ? sel.beam[1] : 50) / 2000; V2.rect(x - b2, -w / 2 + cw, x + b2, w / 2 - cw, "S-GANG"); }
  const br = role(/^Plan/);
  if (br) for (const x0 of [0, (n - 1) * a]) V2.line(x0, -w / 2 + cw, x0 + a, w / 2 - cw, "S-GANG").line(x0, w / 2 - cw, x0 + a, -w / 2 + cw, "S-GANG");
  V2.dim(Lg, -w / 2, Lg, w / 2, -8, `${f0(w * 1000)} CTRS`);
  V2.dim(Lg * 0.6, -clear / 2, Lg * 0.6, clear / 2, 6, `${f0(clear * 1000)} CLEAR`);
  const bm = role(/^Cross/);
  if (br) V2.leader(a / 2, 0, 0, 14, [`PLAN BRACING ${br.desc.toUpperCase()}, END PANELS`]);
  if (bm) V2.leader(a * 4, -w / 2 + cw, 0, -14, [`CROSS BEAM ${bm.desc.toUpperCase()} @ ${f0(a * 1000)}`]);
  // cross-section
  const V3 = view(sh, [30, 90, 260, 260], { x0: -w / 2 - 0.4, x1: w / 2 + 0.4, y0: -0.45, y1: h + 0.25 }, { title: "Section through the gangway" });
  const pd = (sel.post ? sel.post[0] : 100) / 1000, bd = dep(sel.beam);
  const sd = beam ? dep(sel.stringer) : dep(sel.chord), sb = beam ? (sel.stringer ? sel.stringer[1] / 1000 : 0.15) : sd;
  for (const s of [-1, 1]) {
    V3.rect(s * w / 2 - sb / 2, beam ? -sd : -sd / 2, s * w / 2 + sb / 2, beam ? 0 : sd / 2, "S-GANG");
    V3.rect(s * w / 2 - pd / 2, beam ? 0 : sd / 2, s * w / 2 + pd / 2, h, "S-GANG");
    if (!beam) V3.rect(s * w / 2 - sd / 2, h - sd / 2, s * w / 2 + sd / 2, h + sd / 2, "S-GANG");
  }
  const zb = beam ? -bd : -bd / 2;
  V3.rect(-w / 2 + sb / 2, zb, w / 2 - sb / 2, zb + bd, "S-GANG");
  const pl = W.plank || { d: 40, ts: 3, pitch: 50 };
  V3.rect(-clear / 2, zb + bd, clear / 2, zb + bd + pl.d / 1000, "S-PONT");
  V3.dim(-clear / 2, h + 0.1, clear / 2, h + 0.1, 6, `${f0(clear * 1000)} CLEAR`);
  V3.dim(w / 2 + sb / 2, 0, w / 2 + sb / 2, h, -8, f0(h * 1000));
  V3.leader(0, zb + bd + pl.d / 1000, 8, 12, [`DECK PLANK ${pl.d} DEEP, ${pl.ts} mm SKINS @ ${pl.pitch}`]);
  // hinge and rollers
  const H = W.hinge, Ro = W.rollers;
  if (H) {
    const V4 = view(sh, [270, 90, 450, 260], { x0: -0.12, x1: 0.12, y0: -0.08, y1: 0.12 }, { title: "Shore hinge" });
    const Rl = H.R / 1000, pin = H.pin.d / 1000;
    V4.rect(-0.1, -0.06, 0.1, -0.04, "S-STEEL");
    V4.poly([[-Rl, -0.04], [Rl, -0.04], [Rl, 0.04], ...arcPts(0, 0.04, Rl, 0, 180), [-Rl, 0.04]], "S-STEEL", { closed: true });
    V4.circle(0, 0.04, pin / 2, "S-STEEL", { fill: true });
    V4.leader(0, 0.04 + pin / 2, 10, 10, [`PIN Ø${H.pin.d} STAINLESS`, `LUG ${H.lugT} mm, R${H.R}`, `CLEVIS ${H.clevis?.t ?? "–"} mm, HOLE Ø${H.clevis?.dh ?? "–"}`]);
    V4.leader(-0.08, -0.05, -6, -8, [`ANCHORS M${H.anchor?.d ?? "–"} ${H.anchor?.grade ?? ""}`, `WELD ${H.weld?.weld?.leg ?? "–"} mm FILLET`]);
  }
  if (Ro) {
    const V5 = view(sh, [460, 90, 630, 260], { x0: -0.2, x1: 0.2, y0: -0.13, y1: 0.18 }, { title: "Landing rollers" });
    const ax = Ro.axle.d / 1000, wr = 0.1;
    V5.rect(-0.18, -0.1, 0.18, -0.08, "S-PONT");
    V5.circle(0, -0.08 + wr, wr, "S-GANG").circle(0, -0.08 + wr, ax / 2, "S-STEEL", { fill: true });
    V5.leader(0, -0.08 + wr + ax / 2, 8, 10, [`AXLE Ø${Ro.axle.d}`, `WHEEL WLL ${Ro.wheelWLL} kN`]);
    V5.text(0, -0.115, `RUNWAY ${f0(Ro.runway * 1000)} ON THE PONTOON`, { h: 1.8, al: "c", va: "t" });
  }
  const cols = [{ h: "MEMBER", w: 46, al: "l" }, { h: "SECTION", w: 54, al: "l" }, { h: "No.", w: 12 }, { h: "LENGTH m", w: 20 }, { h: "RATIO", w: 14 }];
  sh.text(645, 405, "GANGWAY MEMBERS", { h: 3.5, bold: true });
  const th = sh.table(645, 399, cols, W.members.map((m) => [m.role, m.desc, m.count, f(m.length, 2), f(m.u, 2)]), { rowH: 5.5 });
  const wj = Object.entries(W.joints || {}).filter(([kk]) => kk !== "bolted");
  const jn = { diagonal: "diagonals", post: "post bases", beam: "cross beams" };
  notes(sh, 645, 399 - th - 6, 180, "Notes", [
    `${W.alu ? `Aluminium ${W.alloy || "6061-T6"} (AS/NZS 1664.1)` : "Steel C350L0, hot-dip galvanised"}, ${W.welded ? "welded" : "bolted"}${W.alu && W.welded ? "; heat-affected-zone strengths in the design, 5356 filler" : ""}.`,
    `Welds: ${wj.map(([kk, j]) => `${jn[kk] || kk} ${j.weld.leg} mm fillet`).join(", ") || "–"}.`,
    `Self-weight ${f(W.sw.kgPerM, 1)} kg/m (${f(W.sw.kPa, 2)} kPa); live-load deflection ${f0(W.dLive * 1000)} mm (≤ L/300); first frequency ${f(W.f1, 1)} Hz.`,
    "Handrails at least 1000 mm above the deck, kerbs and a non-slip finish to AS 3962 Cl 3.6.",
    Ro ? `Rollers travel ${f0(Ro.travel * 1000)} mm over the tide; keep the ${f0(Ro.runway * 1000)} mm runway clear on the landing pontoon.` : "",
  ].filter(Boolean));
  frame(sh, r, meta, total);
  return sh;
}

// ------------------------------------------------------------------ PT-500 connections

function connectionSheet(r, F, meta, total) {
  const sh = new Sheet("500", "Connection details");
  const C = r.connections, G = r.guides, B = F.lay.walkW, D = F.walk.sec.deck;
  if (C) {
    const j = C.joint;
    const V = view(sh, [30, 330, 330, 575], { x0: -1.3, x1: 1.3, y0: -B / 2 - 0.4, y1: B / 2 + 0.4 }, { title: "Module joint, plan" });
    V.rect(-1.2, -B / 2, -0.025, B / 2, "S-PONT").rect(0.025, -B / 2, 1.2, B / 2, "S-PONT");
    const ys = [];
    for (let kk = 0; kk < 2 * j.perSide; kk++) { const side = kk < j.perSide ? -1 : 1, idx = kk % j.perSide; ys.push(side * (j.z / 2 - idx * 0.15)); }
    for (const y of ys) V.line(-0.325, y, 0.325, y, "S-STEEL").rect(-0.36, y - 0.04, -0.325, y + 0.04, "S-STEEL").rect(0.325, y - 0.04, 0.36, y + 0.04, "S-STEEL");
    V.dim(0.6, -j.z / 2, 0.6, j.z / 2, -8, `${f0(j.z * 1000)} LEVER ARM`);
    if (j.perSide > 1) V.dim(-0.6, j.z / 2 - 0.15, -0.6, j.z / 2, 8, "150");
    V.leader(0.2, ys[ys.length - 1], 12, 8, [`${2 * j.perSide} × M${j.rod.d} ${j.rod.name.toUpperCase()}`, "650 LONG, NUT AND PLATE WASHER EACH END"]);
    V.text(0, -B / 2 - 0.3, "50 GAP: ELASTOMERIC JOINT PADS BY THE SUPPLIER", { h: 1.8, al: "c" });
    const V2 = view(sh, [340, 330, 630, 575], { x0: -1.3, x1: 1.3, y0: -0.3, y1: D + 0.3 }, { title: "Module joint, elevation" });
    V2.rect(-1.2, 0, -0.025, D, "S-PONT").rect(0.025, 0, 1.2, D, "S-PONT");
    const zr = D * 0.6;
    V2.line(-0.325, zr, 0.325, zr, "S-STEEL").rect(-0.36, zr - 0.04, -0.325, zr + 0.04, "S-STEEL").rect(0.325, zr - 0.04, 0.36, zr + 0.04, "S-STEEL");
    V2.dim(1.2, 0, 1.2, zr, -8, f0(zr * 1000));
    V2.dim(1.2, 0, 1.2, D, -16, f0(D * 1000));
    V2.leader(0.1, zr, 10, 10, [`M${j.rod.d} ROD IN A CAST-IN DUCT OR SLEEVE`, `T* ${f(j.Trod, 1)} kN ≤ φNtf ${f(j.rod.phiNtf, 1)} kN`]);
    const fr = C.finger, Bf = F.lay.fingerW;
    if (fr && F.lay.fingers && !F.lay.alongside) {
      const V3 = view(sh, [30, 90, 330, 320], { x0: -Bf / 2 - 0.8, x1: Bf / 2 + 0.8, y0: -1.0, y1: 1.6 }, { title: F.lay.ports ? "Port root, plan" : "Finger root, plan" });
      V3.rect(-Bf / 2 - 0.6, -0.9, Bf / 2 + 0.6, 0, "S-PONT").rect(-Bf / 2, 0.05, Bf / 2, 1.5, "S-PONT");
      V3.text(0, -0.5, "WALKWAY", { h: 2, al: "c", va: "m" }); V3.text(0, 0.9, F.lay.ports ? "PORT" : "FINGER", { h: 2, al: "c", va: "m" });
      const fy = [];
      for (let kk = 0; kk < 2 * fr.perSide; kk++) { const side = kk < fr.perSide ? -1 : 1, idx = kk % fr.perSide; fy.push(side * (fr.z / 2 - idx * 0.15)); }
      for (const x of fy) V3.line(x, -0.3, x, 0.35, "S-STEEL").rect(x - 0.04, -0.34, x + 0.04, -0.3, "S-STEEL").rect(x - 0.04, 0.35, x + 0.04, 0.39, "S-STEEL");
      V3.dim(-fr.z / 2, 1.5, fr.z / 2, 1.5, 6, `${f0(fr.z * 1000)} LEVER ARM`);
      V3.leader(fy[fy.length - 1], 0.2, 12, 10, [`${2 * fr.perSide} × M${fr.rod.d} ${fr.rod.grade}`, `ROOT MOMENT M* ${f(fr.Mf, 0)} kN·m`]);
    }
  }
  if (G) {
    const ps = r.piles.ps, Dp = ps.kind === "hpile" ? ps.width : ps.D, gap = G.gap, a = G.a, b = G.shs.b / 1000;
    const V4 = view(sh, [340, 90, 630, 320], { x0: -a - 0.4, x1: Dp / 2 + gap + b + 0.4, y0: -Dp / 2 - gap - b - 0.4, y1: Dp / 2 + gap + b + 0.4 }, { title: "Pile guide frame, plan" });
    if (ps.kind === "hpile") V4.rect(-ps.D / 2, -ps.width / 2, ps.D / 2, ps.width / 2, "S-PILE"); else V4.circle(0, 0, Dp / 2, "S-PILE");
    V4.line(-a - 0.3, -Dp / 2 - gap - b - 0.3, -a - 0.3, Dp / 2 + gap + b + 0.3, "S-PONT");
    V4.text(-a - 0.36, 0, "PONTOON FACE", { h: 1.8, al: "c", rot: 90 });
    const ya = Dp / 2 + gap + b / 2;
    for (const s of [-1, 1]) {
      V4.rect(-a - 0.3, s * ya - b / 2, Dp / 2 + gap + b, s * ya + b / 2, "S-STEEL");
      V4.circle(0, s * (Dp / 2 + gap / 2), gap / 2, "S-STEEL");
      V4.rect(-a - 0.3, s * ya - 0.15, -a - 0.28, s * ya + 0.15, "S-STEEL");
    }
    V4.rect(Dp / 2 + gap, -ya + b / 2, Dp / 2 + gap + b, ya - b / 2, "S-STEEL");
    V4.circle(Dp / 2 + gap / 2, 0, gap / 2, "S-STEEL");
    V4.dim(-a - 0.3, -ya - b / 2, Dp / 2 + gap + b, -ya - b / 2, -8, f0((a + 0.3 + Dp / 2 + gap + b) * 1000));
    V4.dim(Dp / 2, 0.02, Dp / 2 + gap, 0.02, 4, f0(gap * 1000), { ext: false });
    V4.leader(-a / 2, ya + b / 2, 0, 10, [`SHS ${G.shs.b} × ${G.shs.t} C350L0 HDG ARMS`, `${G.weld.weld.leg} mm FILLET ALL ROUND AT THE ROOT`]);
    V4.leader(Dp / 2 + gap / 2, 0, 12, -10, [`UHMWPE ROLLERS, ${f0(gap * 1000)} CLEARANCE`, `AXLE Ø${G.axle.d}, RATED FOR ${f(G.H, 1)} kN`]);
    V4.leader(-a - 0.29, -ya, -8, -12, [`BASE PLATE ${G.plate.t} mm`, `4 × M${G.rod.d} ${G.rod.grade} PER ARM`]);
  }
  const nts = [];
  if (C) nts.push(
    `Module joints: ${2 * C.joint.perSide} × M${C.joint.rod.d} ${C.joint.rod.name}; M* ${f(C.joint.Mj, 1)} kN·m, V* ${f(C.joint.V, 1)} kN (AS 4100 Cl 9.3.2).`,
    C.finger && F.lay.fingers && !F.lay.alongside ? `${F.lay.ports ? "Port" : "Finger"} roots: ${2 * C.finger.perSide} × M${C.finger.rod.d}, berthing load ${f(C.finger.Fb, 1)} kN at the tip.` : "");
  if (G) nts.push(`Pile guide: H* ${f(G.H, 1)} kN, M* ${f(G.M, 1)} kN·m per arm. Hot-dip galvanise after fabrication; isolate from aluminium with neoprene.`);
  if (F.mt !== "piles") nts.push(`No pile guides: the pontoon is held by ${MOOR_NAMES[F.mt]} (PT-300).`);
  nts.push("Stainless rods and nuts: anti-galling compound on threads; isolate dissimilar metals.", "Cleats, fenders and services to the marina fit-out drawings, within the superimposed dead load allowed.");
  notes(sh, 645, 575, 180, "Notes", nts.filter(Boolean));
  frame(sh, r, meta, total);
  return sh;
}

// ------------------------------------------------------------------ PT-600 schedules

/** Quantities, reinforcement and members as rows, for the sheet and for the CSV export. */
export function schedules(r) {
  const F = facts(r), p = r.project, lay = F.lay;
  const quant = [], wk = F.walk, fn = F.fin, M = r.piles;
  const fingersOn = lay.fingers && !lay.alongside;
  quant.push(["Walkway modules", `${f0(lay.moduleL * 1000)} × ${f0(lay.walkW * 1000)} × ${f0(wk.sec.deck * 1000)}`, lay.totalModules, "No.", `${f((wk.sec.w * lay.moduleL) / 9.80665, 2)} t each`]);
  if (fingersOn && lay.totalFingers) quant.push([lay.ports ? "Jet-ski ports" : "Finger pontoons", `${f0(lay.fingerL * 1000)} × ${f0(lay.fingerW * 1000)} × ${f0(fn.sec.deck * 1000)}`, lay.totalFingers, "No.", `${f((fn.sec.w * lay.fingerL) / 9.80665, 2)} t each`]);
  const land = r.gangwayDesign?.landing;
  if (land && land.B > lay.walkW) quant.push(["Gangway landing module", `${f0(lay.moduleL * 1000)} × ${f0(land.B * 1000)} ${land.kind}`, 1, "No.", "in place of one walkway module"]);
  if (F.mt === "piles") {
    quant.push(["Guide piles", M.ps.desc, F.piles.length, "No.", `${f(M.pileTop - M.toe, 2)} m long each`]);
    if (r.guides) quant.push(["Pile guide frames", `SHS ${r.guides.shs.b} × ${r.guides.shs.t} C350L0`, F.piles.length, "No.", ""]);
  } else if (F.mt === "chains" || F.mt === "elastic") {
    quant.push([F.mt === "chains" ? "Mooring chains" : "Elastic mooring lines", F.mt === "chains" ? `Ø${M.d} studless R3 × ${f(M.chainLen, 1)} m` : `${M.count} × ${M.F} kN units, riser Ø${M.chainD}`, F.anchors.length, "No.", F.mt === "chains" ? `${f(F.anchors.length * M.chainLen, 0)} m in all` : ""]);
    const ak = M.block?.kind || "block";
    quant.push([`${cap1(anchorWord(ak))} anchors`, ak === "block" ? `${f0(M.block.side * 1000)} cube` : ak === "screw" ? `${M.anchor?.screw?.count ?? ""} × Ø${f0((M.anchor?.screw?.Dh || 0) * 1000)} helix` : `${f0(M.anchor?.mass || 0)} kg`, F.anchors.length, "No.", ak === "block" ? `${f(M.block.side ** 3 * F.anchors.length, 1)} m³ concrete` : ""]);
  } else if (F.mt === "arms") {
    quant.push(["Mooring arms", `CHS ${f(M.d, 1)} × ${f(M.t, 1)} × ${f0(M.La * 1000)}`, F.arms.length, "No.", `pins Ø${M.pin?.d}`]);
  }
  quant.push(["Gangway", `${f(r.gangwayDesign.L, 1)} m × ${f0(lay.gangwayW * 1000)} clear, ${r.gangwayDesign.type || "truss"}`, 1, "No.", `${f(r.gangwayDesign.sw.kgPerM * r.gangwayDesign.L, 0)} kg`]);
  if (r.connections) quant.push(["Module joint rods", `M${r.connections.joint.rod.d} ${r.connections.joint.rod.grade} × 650`, 2 * r.connections.joint.perSide * Math.max(0, lay.totalModules - lay.arms), "No.", ""]);
  const reo = [];
  if (F.conc) {
    const sec = wk.sec.parts, per = lay.moduleL * 2 * (sec.B + sec.D);
    reo.push(["Walkway shell mesh", F.mesh.name, `${f(per, 1)} m² (deck, base, walls)`, lay.totalModules, `${f(per * lay.totalModules, 0)} m² + laps`]);
  }
  if (F.fingerConc && fingersOn) {
    const sec = fn.sec.parts, per = lay.fingerL * 2 * (sec.B + sec.D);
    reo.push([`${lay.ports ? "Port" : "Finger"} shell mesh`, F.fingerMesh.name, `${f(per, 1)} m² (deck, base, walls)`, lay.totalFingers, `${f(per * lay.totalFingers, 0)} m² + laps`]);
  }
  if (F.mt === "piles" && M.ps.kind === "concrete") {
    const c = F.pile, len = M.pileTop - M.toe - 0.1, db = +c.db, nb = +c.bars, b = +c.b / 1000;
    const kg = (d, l) => ((Math.PI * (d / 1000) ** 2) / 4) * l * STEEL_DENSITY;
    reo.push(["Pile longitudinal bars", `N${db}`, `${nb} × ${f(len, 2)} m`, F.piles.length, `${f(kg(db, len) * nb * F.piles.length, 0)} kg`]);
    if (+c.lig > 0) {
      const nt = Math.ceil(len / (+c.ligS / 1000)) + 1, inner = b - 2 * (+c.cover / 1000) - +c.lig / 1000;
      const lt = c.shape === "round" ? Math.PI * inner : 4 * inner + 2 * 10 * (+c.lig / 1000);
      reo.push([c.shape === "round" ? "Pile helix" : "Pile ties", `N${c.lig} @ ${c.ligS}`, `${nt} × ${f(lt, 2)} m`, F.piles.length, `${f(kg(+c.lig, lt) * nt * F.piles.length, 0)} kg`]);
    }
  }
  if (F.anchors.length && M.block?.kind === "block" && M.fittings?.ubar) reo.push(["Anchor U-bars", `N${M.fittings.ubar.db}`, `1 × ${f((2 * Math.min(M.block.side - 0.15, M.fittings.ubar.Lsy / 1000) + 0.6), 2)} m`, F.anchors.length, ""]);
  const mem = [];
  const W = r.gangwayDesign, dens = W.alu ? ALU_DENSITY : STEEL_DENSITY;
  for (const m of W.members) {
    const s = m.section, A = s && s.length === 3 ? 2 * s[2] * (s[0] + s[1] - 2 * s[2]) : 0;
    mem.push(["Gangway", m.role, m.desc, m.count, f(m.length, 2), A ? f(A * 1e-6 * dens * m.length * m.count, 0) : ""]);
  }
  if (r.frames) for (const [kk, fr] of Object.entries(r.frames)) {
    if (kk === "finger" && !fingersOn) continue;
    const n = kk === "walkway" ? lay.totalModules : lay.totalFingers, len = kk === "walkway" ? lay.moduleL : lay.fingerL;
    mem.push([`${cap1(kk)} frames`, "Stringers", fr.stringerDesc, 2 * n, f(len, 2), ""]);
    mem.push([`${cap1(kk)} frames`, "Joists", fr.joistDesc, n * (Math.floor(len / fr.spacing) + 1), f(kk === "walkway" ? lay.walkW : lay.fingerW, 2), ""]);
  }
  for (const kk of ["walkway", "finger"]) {
    const st = r.struct?.[kk]?.steel;
    if (!st || (kk === "finger" && !fingersOn)) continue;
    const n = kk === "walkway" ? lay.totalModules : lay.totalFingers, len = kk === "walkway" ? lay.moduleL : lay.fingerL;
    if (st.stiffener) mem.push([`Steel ${kk}`, "Deck stiffeners", `FB ${st.stiffener.h} × ${st.stiffener.t}`, "", f(len, 2), ""]);
    if (st.crossBeam) mem.push([`Steel ${kk}`, "Cross beams", st.crossBeam.r.desc, n * (Math.floor(len / st.crossBeam.sp) + 1), f(kk === "walkway" ? lay.walkW : lay.fingerW, 2), ""]);
  }
  if (r.guides) mem.push(["Pile guides", "Arms and cross member", `SHS ${r.guides.shs.b} × ${r.guides.shs.t} C350L0`, 3 * F.piles.length, f(r.guides.a + 0.3, 2), f(r.guides.shs.mass * (r.guides.a + 0.3) * 3 * F.piles.length, 0)]);
  if (F.mt === "arms") mem.push(["Moorings", "Arms", `CHS ${f(M.d, 1)} × ${f(M.t, 1)} G350`, F.arms.length, f(M.La, 2), f(((Math.PI * (M.d * M.d - (M.d - 2 * M.t) ** 2)) / 4) * 1e-6 * STEEL_DENSITY * M.La * F.arms.length, 0)]);
  return { quant, reo, mem };
}

function scheduleSheet(r, F, meta, total) {
  const sh = new Sheet("600", "Schedules: quantities, reinforcement and members");
  const S = schedules(r);
  sh.text(30, 571, "QUANTITY SCHEDULE", { h: 3.5, bold: true });
  let y = 565;
  y -= sh.table(30, y, [{ h: "ITEM", w: 52, al: "l" }, { h: "SIZE / TYPE", w: 120, al: "l" }, { h: "QTY", w: 16 }, { h: "UNIT", w: 14 }, { h: "REMARKS", w: 60, al: "l" }], S.quant, { rowH: 6 }) + 14;
  if (S.reo.length) {
    sh.text(30, y, "REINFORCEMENT SCHEDULE", { h: 3.5, bold: true });
    y -= 6;
    y -= sh.table(30, y, [{ h: "ELEMENT", w: 52, al: "l" }, { h: "BAR / MESH", w: 30 }, { h: "PER UNIT", w: 70 }, { h: "UNITS", w: 18 }, { h: "TOTAL", w: 40 }], S.reo, { rowH: 6 }) + 14;
  }
  sh.text(30, y, "MEMBER SCHEDULE", { h: 3.5, bold: true });
  y -= 6;
  sh.table(30, y, [{ h: "ASSEMBLY", w: 40, al: "l" }, { h: "MEMBER", w: 46, al: "l" }, { h: "SECTION", w: 70, al: "l" }, { h: "No.", w: 16 }, { h: "LENGTH m", w: 22 }, { h: "MASS kg", w: 22 }], S.mem, { rowH: 5.5 });
  notes(sh, 645, 575, 180, "Notes", [
    "Quantities are for the design shown, without wastage or spares.",
    "Mesh areas are developed shell areas; add laps to AS 3600 Cl 13.2.3.",
    "Hollow-section masses are from the nominal wall; check against the supplier's tables.",
    "Bend bars to the AS 3600 Cl 13.1 minimum diameters.",
    "Every value on these drawings comes from the calculation report of the same project: re-issue both together after any change.",
  ]);
  frame(sh, r, meta, total);
  return sh;
}

// ------------------------------------------------------------------ the set

/** The full drawing set for a design result. meta: { status, rev, drawn, checked, date, prefix, version }. */
export function buildSheets(r, meta = {}) {
  const F = facts(r);
  const m = { status: "Preliminary", rev: "A", prefix: "PT", date: new Date().toISOString().slice(0, 10), ...meta };
  const moorTitle = { piles: "Guide piles: details and schedule", chains: "Chain moorings: details and schedule", elastic: "Elastic moorings: details and schedule", arms: "Mooring arms: details and schedule" }[F.mt];
  const makers = [
    ["000", "Cover sheet, drawing list and general notes", null],
    ["100", "General arrangement plan", gaPlan],
    ["101", "Elevation and cross-section", elevations],
    ["200", "Pontoon sections and module plan", pontoonSheet],
    ["300", moorTitle, F.mt === "piles" ? pileSheet : mooringSheet],
    ["400", "Gangway: general arrangement and details", gangwaySheet],
    ["500", "Connection details", connectionSheet],
    ["600", "Schedules: quantities, reinforcement and members", scheduleSheet],
  ];
  const list = makers.map(([no, title]) => ({ no, title }));
  return makers.map(([, , fn], i) => {
    const mi = { ...m, index: i + 1 };
    return fn ? fn(r, F, mi, makers.length) : cover(r, F, mi, list);
  });
}

/** Every schedule as CSV text, including the full pile, anchor or arm setting-out list. */
export function schedulesCSV(r) {
  const S = schedules(r), F = facts(r);
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const out = [];
  const sec = (name, head, rows) => { out.push(q(name)); out.push(head.map(q).join(",")); rows.forEach((x) => out.push(x.map(q).join(","))); out.push(""); };
  sec("Quantities", ["Item", "Size / type", "Qty", "Unit", "Remarks"], S.quant);
  if (S.reo.length) sec("Reinforcement", ["Element", "Bar / mesh", "Per unit", "Units", "Total"], S.reo);
  sec("Members", ["Assembly", "Member", "Section", "No.", "Length m", "Mass kg"], S.mem);
  if (F.piles.length) sec("Piles", ["Mark", "x m", "y m", "Top RL", "Seabed RL", "Toe RL", "Length m"], F.piles.map((p) => [p.mark, p.x.toFixed(3), p.y.toFixed(3), p.top.toFixed(3), (+p.bed).toFixed(3), p.toe.toFixed(3), (p.top - p.toe).toFixed(3)]));
  if (F.anchors.length) sec("Anchors", ["Mark", "x m", "y m", "Bed RL", "Kind"], F.anchors.map((a) => [a.mark, a.x.toFixed(3), a.y.toFixed(3), (+a.z).toFixed(3), a.anchorKind || "block"]));
  if (F.arms.length) sec("Arms", ["Mark", "Pontoon x", "Pontoon y", "Pontoon RL", "Quay x", "Quay y", "Hinge RL"], F.arms.map((a) => [a.mark, ...a.p0.map((v) => v.toFixed(3)), ...a.p1.map((v) => v.toFixed(3))]));
  return out.join("\r\n");
}
