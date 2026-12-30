// Cone penetration tests: reading the file a contractor sends (GEF, AGS 4, CSV,
// text or an Excel sheet), and turning the sounding into soil layers.
//
// A sounding is kept as { name, x, y, corrected, rows: [[depth, qc, fs, u2], ...] }
// with depth in m, qc in MPa, fs and u2 in kPa.

import { parseDelimited } from "./ssi.js";
import { PRESETS, layerFrom } from "./project.js";

const PA = 100, GW = 9.81, NKT = 14, AREA = 0.8; // atmospheric pressure, water, cone factor, net area ratio
const log = Math.log10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const median = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0; };

// ------------------------------------------------------------------ reading

const COLS = [
  ["rf", /^(rf|r_f|fr|friction ratio|scpt_frr|wrijvingsgetal)(?![a-z])/i],
  ["z", /^(depth|penetration|test depth|z|d|diepte|tiefe|sondeerlengte|scpt_dpth|profondeur)(?![a-z])/i],
  ["qt", /^(qt|q_t|corrected (cone|tip)|scpt_qt)(?![a-z])/i],
  ["qc", /^(qc|q_c|cone|tip|conusweerstand|scpt_res|measured cone)(?![a-z])/i],
  ["fs", /^(fs|f_s|sleeve|local friction|side friction|friction|plaatselijke wrijving|scpt_fres)(?![a-z])/i],
  ["u2", /^(u2|u_2|u|pore|pwp|pore pressure|waterspanning|scpt_pwp2)(?![a-z0-9])/i],
];
// kPa in one of the unit
const PRESSURE = [[/mpa|mn\/m|n\/mm/i, 1000], [/kpa|kn\/m/i, 1], [/\bbar/i, 100], [/kg\/cm|kgf\/cm/i, 98.07], [/tsf/i, 95.76], [/psi/i, 6.895], [/\bpa\b/i, 0.001]];
const pressure = (t) => PRESSURE.find(([re]) => re.test(t || ""))?.[1] ?? null;
const lengthOf = (t) => (/\bmm\b/i.test(t) ? 0.001 : /\bcm\b/i.test(t) ? 0.01 : /\b(ft|feet)\b/i.test(t) ? 0.3048 : /\bm\b|met/i.test(t) ? 1 : null);
const val = (c) => { const s = String(c ?? "").trim(); return s !== "" && Number.isFinite(+s) ? +s : NaN; };

// One sounding from columns of numbers: factors to m and kPa, missing-value codes, tidying and thinning.
function sounding(name, body, cols, unit, extra = {}) {
  const notes = [], raw = [];
  const read = (r, k) => { if (cols[k] === undefined) return NaN; const v = val(r[cols[k]]); return !Number.isFinite(v) || v === extra.gone?.[k] || [-9999, -999, -99999, 999999].includes(v) ? NaN : v; };
  const vals = (k) => body.map((r) => read(r, k)).filter(Number.isFinite);
  const qk = cols.qt !== undefined ? "qt" : "qc", U = { ...unit };
  // units the file does not say are told by the size of the numbers
  if (!U.z) U.z = 1;
  if (!U[qk]) { U[qk] = median(vals(qk)) > 100 ? 1 : 1000; notes.push(`The file does not give the unit of the cone resistance: taken as ${U[qk] === 1 ? "kPa" : "MPa"}.`); }
  if (cols.fs !== undefined && !U.fs) { U.fs = Math.max(0, ...vals("fs")) < 3 ? 1000 : 1; notes.push(`The file does not give the unit of the sleeve friction: taken as ${U.fs === 1 ? "kPa" : "MPa"}.`); }
  if (cols.u2 !== undefined && !U.u2) U.u2 = Math.max(0, ...vals("u2").map(Math.abs)) < 3 ? 1000 : 1;
  for (const r of body) {
    const z = Math.abs(read(r, "z") * U.z), q = read(r, qk) * U[qk];
    let f = cols.fs !== undefined ? read(r, "fs") * U.fs : NaN;
    if (!Number.isFinite(f) && cols.rf !== undefined) f = (read(r, "rf") / 100) * q;
    const u = cols.u2 !== undefined ? read(r, "u2") * U.u2 : 0;
    if (z > 0 && q > 0 && Number.isFinite(f)) raw.push([z, q / 1000, Math.max(0, f), Number.isFinite(u) ? u : 0]);
  }
  raw.sort((a, b) => a[0] - b[0]);
  if (raw.length < 5) throw new Error(cols.fs === undefined && cols.rf === undefined ? "it has no sleeve friction (fs) or friction ratio (Rf), which are needed to tell sand from clay" : "it has fewer than five readings with a depth, a cone resistance and a sleeve friction");
  // means over 0.1 m, or more for a very deep one: enough for layers and light to keep
  const step = Math.max(0.1, raw.at(-1)[0] / 400), rows = [];
  for (let i = 0; i < raw.length;) {
    const bin = Math.floor(raw[i][0] / step + 1e-6), part = [];
    while (i < raw.length && Math.floor(raw[i][0] / step + 1e-6) === bin) part.push(raw[i++]);
    rows.push([0, 1, 2, 3].map((k) => +mean(part.map((p) => p[k])).toFixed(k === 1 ? 3 : k ? 1 : 3)));
  }
  let { x = 0, y = 0 } = extra;
  if (Math.abs(x) > 20000 || Math.abs(y) > 20000) { notes.push(`Its map coordinates (${x}, ${y}) are far from this plan, so it is put at (0, 0). Set where it stands on your plan.`); x = 0; y = 0; }
  return { name: extra.id || name, x, y, corrected: qk === "qt", rows, notes };
}

function readGef(name, text) {
  const cut = /^#EOH\s*=.*$/m.exec(text), head = cut ? text.slice(0, cut.index) : "", keys = {};
  if (!cut) throw new Error("this GEF file has no end of heading (#EOH)");
  for (const m of head.matchAll(/^#(\w+)\s*=\s*(.*)$/gm)) (keys[m[1].toUpperCase()] ||= []).push(m[2].trim());
  const parts = (s) => s.split(",").map((t) => t.trim());
  const cols = {}, unit = {}, gone = {}, want = { 1: "z", 11: "z", 2: "qc", 3: "fs", 4: "rf", 6: "u2" };
  for (const info of (keys.COLUMNINFO || []).map(parts).sort((a, b) => +a[3] - +b[3])) { // corrected depth (11) after length (1), so it wins
    const k = want[+info[3]];
    if (!k) continue;
    cols[k] = +info[0] - 1;
    unit[k] = k === "z" ? lengthOf(info[1]) : pressure(info[1]);
  }
  if (cols.z === undefined || cols.qc === undefined) throw new Error("this GEF file has no depth or cone resistance column");
  for (const v of (keys.COLUMNVOID || []).map(parts)) for (const k of Object.keys(cols)) if (cols[k] === +v[0] - 1) gone[k] = +v[1];
  const sep = keys.COLUMNSEPARATOR?.[0] || null, rec = keys.RECORDSEPARATOR?.[0] || null;
  let lines = text.slice(cut.index + cut[0].length).split(/\r?\n/);
  if (rec) lines = lines.map((l) => l.split(rec)[0]);
  const body = lines.map((l) => l.trim()).filter(Boolean).map((l) => (sep && sep.trim() ? l.split(sep) : l.split(/\s+/)));
  const xy = parts(keys.XYID?.[0] || "").map(Number);
  return [sounding(name, body, cols, unit, { id: keys.TESTID?.[0], x: xy[1] || 0, y: xy[2] || 0, gone })];
}

function readAgs(name, text) {
  const groups = {};
  let g = null;
  for (const r of text.split(/\r?\n/).map((l) => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]))) {
    if (r[0] === "GROUP") g = groups[r[1]] = { head: [], unit: [], data: [] };
    else if (g && r[0] === "HEADING") g.head = r; else if (g && r[0] === "UNIT") g.unit = r; else if (g && r[0] === "DATA") g.data.push(r);
  }
  const t = groups.SCPT;
  if (!t) throw new Error("this AGS file has no cone tests (no SCPT group)");
  const cols = {}, unit = {};
  for (const [k, h] of [["z", "SCPT_DPTH"], ["qc", "SCPT_RES"], ["fs", "SCPT_FRES"], ["rf", "SCPT_FRR"], ["u2", "SCPT_PWP2"]]) { const i = t.head.indexOf(h); if (i >= 0) { cols[k] = i; unit[k] = k === "z" ? 1 : pressure(t.unit[i]); } }
  if (cols.z === undefined || cols.qc === undefined) throw new Error("its cone tests have no depth or cone resistance");
  const id = t.head.indexOf("LOCA_ID"), test = t.head.indexOf("SCPG_TESN"), tests = new Map();
  for (const r of t.data) { const k = [r[id], test >= 0 ? r[test] : ""].filter(Boolean).join(" "); (tests.get(k) || tests.set(k, { hole: r[id], rows: [] }).get(k)).rows.push(r); }
  const L = groups.LOCA, where = (hole) => {
    const r = L?.data.find((d) => d[L.head.indexOf("LOCA_ID")] === hole), pick = (...h) => { for (const k of h) { const v = r ? val(r[L.head.indexOf(k)]) : NaN; if (Number.isFinite(v)) return v; } return 0; };
    return { x: pick("LOCA_LOCX", "LOCA_NATE"), y: pick("LOCA_LOCY", "LOCA_NATN") };
  };
  return [...tests].map(([k, v]) => sounding(name, v.rows, cols, unit, { id: k || name, ...where(v.hole) }));
}

function readRows(name, rows) {
  let at = -1, cols = {};
  const find = (r) => { const c = {}; r.forEach((cell, i) => { const t = String(cell).trim(), hit = COLS.find(([k, re]) => c[k] === undefined && re.test(t)); if (hit) c[hit[0]] = i; }); return c; };
  for (let i = 0; i < Math.min(rows.length, 120); i++) { const c = find(rows[i]); if (c.z !== undefined && (c.qc !== undefined || c.qt !== undefined)) { at = i; cols = c; break; } }
  const unit = {}, numeric = (r) => r.filter((c) => Number.isFinite(val(c))).length;
  if (at < 0) { // no headings: depth, qc, fs and perhaps u2, in the usual order
    const first = rows.findIndex((r) => numeric(r) >= 3);
    if (first < 0) throw new Error("no table with a depth and a cone resistance (qc) was found");
    cols = { z: 0, qc: 1, fs: 2, ...(numeric(rows[first]) > 3 ? { u2: 3 } : {}) };
    const s = sounding(name, rows.slice(first), cols, unit);
    s.notes.unshift("The table has no headings: the columns were read as depth, cone resistance, sleeve friction and pore pressure.");
    return s;
  }
  const below = rows[at + 1] || [];
  for (const [k, i] of Object.entries(cols)) {
    const own = String(rows[at][i]).replace(/^\s*[a-z_]+\d?/i, ""), next = Number.isFinite(val(below[i])) ? "" : String(below[i] ?? "");
    unit[k] = k === "z" ? lengthOf(own) || lengthOf(next) : pressure(own) || pressure(next);
  }
  return sounding(name, rows.slice(at + 1), cols, unit);
}

/** The soundings in a file: text, or the sheets of a workbook ([{ name, rows }]). Throws, in plain words, when there is none. */
export function readCpt(file, content) {
  const name = String(file || "CPT").replace(/\.[^.]+$/, "");
  if (Array.isArray(content)) {
    const out = [];
    let why = null;
    for (const s of content) { try { out.push(readRows(content.length > 1 ? s.name : name, s.rows)); } catch (e) { why ||= e; } }
    if (!out.length) throw why || new Error("the workbook is empty");
    return out;
  }
  const text = String(content || "");
  if (/^\s*#GEFID/im.test(text)) return readGef(name, text);
  if (/^"GROUP"\s*,/m.test(text)) return readAgs(name, text);
  const lines = text.split(/\r?\n/), split = lines.filter((l) => /[\t;,]/.test(l)).length > lines.length / 4;
  return [readRows(name, split ? parseDelimited(text) : lines.map((l) => l.trim().split(/\s{2,}/.test(l.trim()) ? /\s{2,}/ : /\s+/)).filter((r) => r[0] !== ""))];
}

// ------------------------------------------------------------------ interpreting

/**
 * Each reading with its stresses and soil behaviour (Robertson 2009; unit weight
 * after Robertson and Cabal 2010): { z, h, qt, fs, gamma, sv, u, sve, Ic, Qtn, Fr }.
 */
export function interpret(cpt, waterTable) {
  const wt = Math.max(0, +waterTable || 0), rows = cpt.rows || [], out = [];
  let sv = 0, above = 0;
  rows.forEach(([z, qc, fs, u2], i) => {
    const bottom = i + 1 < rows.length ? (z + rows[i + 1][0]) / 2 : z + (z - (rows[i - 1]?.[0] ?? 0)) / 2, h = bottom - above;
    const qt = qc * 1000 + (cpt.corrected ? 0 : (u2 || 0) * (1 - AREA));
    const gamma = clamp(GW * (0.27 * log(clamp((fs / qt) * 100, 0.1, 10)) + 0.36 * log(Math.max(qt, 1) / PA) + 1.236), 13, 22);
    const s = sv + gamma * (z - above), u = Math.max(0, z - wt) * GW, e = Math.max(1, s - u), net = Math.max(1, qt - s), Fr = clamp((fs / net) * 100, 0.1, 10);
    let n = 1, Ic = 2.6, Qtn = 1;
    for (let k = 0; k < 30; k++) {
      Qtn = Math.max(1, (net / PA) * Math.min(1.7, (PA / e) ** n));
      Ic = Math.hypot(3.47 - log(Qtn), 1.22 + log(Fr));
      const next = clamp(0.381 * Ic + 0.05 * (e / PA) - 0.15, 0.5, 1);
      if (Math.abs(next - n) < 1e-4) break;
      n = (n + next) / 2;
    }
    out.push({ z, top: above, h, qt, fs, gamma, sv: s, u, sve: e, net, Ic, Qtn, Fr });
    sv += gamma * h; above = bottom;
  });
  return out;
}

const suOf = (r) => r.net / NKT;
function soilOf(r) {
  if (r.Ic > 3.6) return "organic";
  if (r.Ic > 2.95) { const su = suOf(r); return su < 12 ? "marineClay" : su < 40 ? "softClay" : su < 75 ? "firmClay" : su < 200 ? "stiffClay" : "hardClay"; }
  if (r.Ic > 2.6) return suOf(r) < 40 ? "softSilt" : "silt";
  if (r.Ic > 2.05) return "siltySand";
  if (r.Ic > 1.31) return r.Qtn < 50 ? "looseSand" : r.Qtn < 130 ? "sand" : "denseSand";
  return "gravel";
}

/** The sounding cut into layers at least `thin` metres thick: [{ key, top, bottom, rows }]. */
export function cutCpt(cpt, waterTable, thin = 0.5) {
  const rows = interpret(cpt, waterTable), runs = [];
  for (const r of rows) { const key = soilOf(r), last = runs.at(-1); if (last && last.key === key) last.rows.push(r); else runs.push({ key, rows: [r] }); }
  const thick = (x) => x.rows.reduce((a, r) => a + r.h, 0), mid = (x) => [mean(x.rows.map((r) => r.Ic)), mean(x.rows.map((r) => log(r.qt)))];
  const apart = (a, b) => { const [i, q] = mid(a), [j, p] = mid(b); return Math.abs(i - j) + Math.abs(q - p); };
  while (runs.length > 1) {
    const i = runs.reduce((b, x, k) => (thick(x) < thick(runs[b]) ? k : b), 0);
    if (thick(runs[i]) >= thin - 1e-9) break;
    // the thinnest band joins whichever neighbour is more like it
    const j = i === 0 ? 1 : i === runs.length - 1 ? i - 1 : apart(runs[i], runs[i - 1]) <= apart(runs[i], runs[i + 1]) ? i - 1 : i + 1;
    const [a, b] = i < j ? [i, j] : [j, i], big = thick(runs[a]) >= thick(runs[b]) ? runs[a].key : runs[b].key;
    runs.splice(a, 2, { key: big, rows: [...runs[a].rows, ...runs[b].rows] });
    for (let k = runs.length - 1; k > 0; k--) if (runs[k].key === runs[k - 1].key) { runs[k - 1].rows.push(...runs[k].rows); runs.splice(k, 1); }
  }
  let z = 0;
  return runs.map((x) => { const top = z; z += thick(x); return { ...x, top, bottom: z }; });
}

/**
 * Soil layers from a sounding. Sands: E = 0.015·10^(0.55·Ic+1.68)·(qt − σv)
 * and φ' = 17.6 + 11·log Qtn. Clays: su = (qt − σv)/14, OCR = 0.33·Qt and
 * mv = 1/M with M = αM·(qt − σv), αM = Qt up to 14 (Robertson 2009). What a
 * cone cannot tell (cv, creep, ν) stays at the typical soil's value.
 */
export function layersFromCpt(cpt, waterTable, thin = 0.5) {
  const r2 = (v, d) => +v.toFixed(d), cuts = cutCpt(cpt, waterTable, thin);
  let z = 0;
  return cuts.map((c) => {
    const bottom = r2(c.bottom, 2), thickness = r2(bottom - z, 2);
    z = bottom;
    const l = { ...layerFrom(c.key, thickness), name: PRESETS[c.key].name }, avg = (f) => median(c.rows.map(f));
    l.gamma = l.gammaSat = r2(avg((r) => r.gamma), 1);
    if (l.consolidating) {
      const Qt = avg((r) => r.net / r.sve);
      l.su = Math.round(avg(suOf)); l.OCR = r2(clamp(0.33 * Qt, 1, 20), 1);
      if (l.OCR >= 1.5) l.Ca = +(l.Ca * (l.Cr / l.Cc)).toPrecision(2); // overconsolidated: it creeps along Cr
      l.model = "mv"; l.mv = +(1000 / avg((r) => Math.max(1, Math.min(14, r.net / r.sve)) * r.net)).toPrecision(3);
    } else {
      l.E = Math.round(avg((r) => 0.015 * 10 ** (0.55 * Math.min(2.6, r.Ic) + 1.68) * r.net) / 100) * 100;
      l.phi = Math.round(clamp(avg((r) => 17.6 + 11 * log(r.Qtn)), 26, 45)); l.c = 0;
      l.qc = r2(avg((r) => r.qt) / 1000, 1);
    }
    return l;
  });
}
