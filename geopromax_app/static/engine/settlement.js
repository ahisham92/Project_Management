// Settlement at a point: in-situ stresses, immediate settlement, primary
// consolidation with its rate (Terzaghi, with wick drains if any), and
// secondary compression.
//
// Units: m, kPa, years; settlement in m. Loads can be applied in stages: each
// load has the time it goes on (t0, years). The final settlement of each stage
// is worked out from the stresses of every load on by then; the increase it
// brings consolidates from that stage's time. When a stage takes stress off (a
// preload removed, the water rising), each sub-layer goes on from where it had
// got to by then: it swells along Cr, and it remembers the most it has carried.

import { buildRects, deltaSigma, checkPoints, foundingDepth, outline, insidePolygon } from "./stress.js";
import { profileAt, under } from "./ground.js";
import { columnFactor, janbuStrain, janbuModulus, collapseStrain } from "./improve.js";

export const GAMMA_W = 9.81;
const log10 = Math.log10;
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);

/** Average degree of consolidation U for a time factor Tv (Terzaghi 1925). */
export function degreeOfConsolidation(Tv) {
  if (!(Tv > 0)) return 0;
  if (Tv < 0.01) return Math.sqrt((4 * Tv) / Math.PI);
  let U = 1;
  for (let m = 0; m < 200; m++) {
    const M = (Math.PI * (2 * m + 1)) / 2, term = (2 / (M * M)) * Math.exp(-M * M * Tv);
    U -= term;
    if (term < 1e-14) break;
  }
  return Math.min(1, Math.max(0, U));
}

/** Time factor for a degree of consolidation U (0..1), by bisection. */
export function timeFactor(U) {
  if (U <= 0) return 0;
  if (U >= 1) return Infinity;
  let lo = 0, hi = 10;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (degreeOfConsolidation(mid) < U) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

export const drainagePath = (l) => (l.drainage === "single" ? +l.thickness : +l.thickness / 2);

/** Radial consolidation to vertical (wick) drains: Barron (1948) / Hansbo (1981),
 *  ideal drains with no smear or well resistance. */
export function radialDegree(drains, t) {
  if (!drains || !drains.on || !(t > 0)) return 0;
  const s = num(drains.spacing), dw = num(drains.dw), ch = num(drains.ch);
  if (!(s > 0) || !(dw > 0) || !(ch > 0)) return 0;
  const de = (drains.pattern === "square" ? 1.13 : 1.05) * s, n = de / dw;
  if (!(n > 1)) return 1;
  const F = Math.max(0.05, Math.log(n) - 0.75);
  return 1 - Math.exp((-8 * ch * t) / (de * de * F));
}

/** Degree of consolidation of a layer a time t after its load went on. */
export function layerDegree(l, t) {
  if (!(t > 0)) return 0;
  const cv = num(l.cv), H = drainagePath(l);
  const Uv = cv > 0 && H > 0 ? degreeOfConsolidation((cv * t) / (H * H)) : ((l.drains && l.drains.on) || (l.columns && l.columns.on && l.columns.drain) ? 0 : 1);
  const Ur = radialDegree(l.drains, t), c = l.columns;
  // stone columns drain the clay between them too, when asked to
  const Uc = c && c.on && c.drain ? radialDegree({ on: true, spacing: c.spacing, pattern: c.pattern, dw: c.dia, ch: c.ch }, t) : 0;
  return 1 - (1 - Uv) * (1 - Ur) * (1 - Uc);
}

/** Years for a layer to reach a degree of consolidation U. */
export function timeTo(l, U) {
  if (layerDegree(l, 1e-9) >= U) return 0;
  let lo = 1e-9, hi = 1e-3;
  while (layerDegree(l, hi) < U && hi < 1e7) hi *= 4;
  if (hi >= 1e7) return Infinity;
  for (let i = 0; i < 80; i++) { const mid = Math.sqrt(lo * hi); if (layerDegree(l, mid) < U) lo = mid; else hi = mid; }
  return hi;
}

/** Layer tops from the ground surface, in m. */
export function layerTops(layers) {
  const tops = [];
  let z = 0;
  for (const l of layers) { tops.push(z); z += +l.thickness || 0; }
  return tops;
}

/** Total and effective vertical stress and pore pressure at depth z. */
export function initialStress(layers, waterTable, z) {
  const wt = Math.max(0, +waterTable || 0);
  let sigma = 0, top = 0;
  for (const l of layers) {
    if (top >= z) break;
    const bot = Math.min(top + (+l.thickness || 0), z);
    const dry = Math.max(0, Math.min(bot, wt) - top), wet = Math.max(0, bot - top - dry);
    sigma += dry * +l.gamma + wet * +l.gammaSat;
    top += +l.thickness || 0;
  }
  const u = Math.max(0, z - wt) * GAMMA_W;
  return { total: sigma, u, eff: sigma - u };
}

/** Change in void ratio for a layer going from σ'0 to σ'f with σ'p.
 *  Unloading (σ'f < σ'0) swells back along Cr. */
export function voidRatioChange(l, s0, sf, sp) {
  if (!(s0 > 0) || sf === s0) return 0;
  const Cc = +l.Cc || 0, Cr = +l.Cr || 0;
  // unloading cannot take the soil into tension; the floor never lifts σ'f above σ'0
  if (sf < s0) sf = Math.max(sf, 0.05 * s0, Math.min(1, s0));
  if (sf <= sp) return Cr * log10(sf / s0);
  if (s0 >= sp) return Cc * log10(sf / s0);
  return Cr * log10(sp / s0) + Cc * log10(sf / sp);
}

/** Constrained (oedometer) modulus from E and ν. */
export function constrainedModulus(E, nu) {
  const v = Math.min(Math.max(+nu || 0, 0), 0.49);
  return (E * (1 - v)) / ((1 + v) * (1 - 2 * v));
}

const start = (l) => Math.max(0, +l.t0 || 0);
/** When a load is taken off again: Infinity when it stays. */
export const removedAt = (l) => (num(l.t1) > start(l) ? +l.t1 : Infinity);

/** The distinct stages: [{t, loads}] with every load on at time t. `more` adds times at which something else changes. */
export function stagesOf(loads, more = []) {
  const on = (loads || []).filter((l) => l.on !== false);
  const times = [...new Set([...on.map(start), ...on.map(removedAt).filter(Number.isFinite), ...more])].sort((a, b) => a - b);
  if (!times.length) times.push(0);
  return times.map((t) => ({ t, loads: on.filter((l) => start(l) <= t && t < removedAt(l)) }));
}

/** The changes of the water level after the start, in order: [{t, depth}]. */
export const waterSteps = (project) => (project.water || []).filter((w) => num(w.t) > 0 && Number.isFinite(+w.depth) && w.depth !== null).map((w) => ({ t: +w.t, depth: Math.max(0, +w.depth) })).sort((a, b) => a.t - b.t);
export const waterAt = (project, t) => waterSteps(project).reduce((d, w) => (w.t <= t ? w.depth : d), Math.max(0, num(project.waterTable)));
const wettings = (layers) => layers.filter((l) => l.collapse && l.collapse.on).map((l) => Math.max(0, num(l.collapse.t)));

/** Total vertical stress at depth z under a load: (z, load) => kPa. */
export const overburdenOf = (project) => (z, l) => initialStress((l ? under(project, l) : project).layers || [], Math.max(0, num(project.waterTable)), z).total;

/** The stages with their rectangles, ready for computePoint. */
export function prepare(project) {
  const layers = project.layers || [], wt = Math.max(0, num(project.waterTable)), overburden = overburdenOf(project);
  let before = [], water = wt;
  return stagesOf(project.loads, [...waterSteps(project).map((w) => w.t), ...wettings(layers)]).map((s, i) => {
    // what this stage adds to the one before, and what it takes away
    const plus = buildRects(s.loads.filter((l) => !before.includes(l)), overburden);
    const minus = buildRects(before.filter((l) => !s.loads.includes(l)), overburden).map((r) => ({ ...r, q: -r.q, disc: r.disc && { ...r.disc } }));
    const added = [...plus, ...minus], depth = waterAt(project, s.t);
    const unloads = i > 0 && (added.some((r) => r.q < 0) || depth < water);
    before = s.loads; water = depth;
    return { ...s, added, unloads, water: depth, rects: buildRects(s.loads, overburden) };
  });
}

/** A layer cut into sub-layers: `n` of them, with a cut at every founding level
 *  inside it, so that no sub-layer is part above and part below a foundation. */
export function cutLayer(top, bottom, levels, n) {
  const cuts = [top, ...levels.filter((z) => z > top + 1e-6 && z < bottom - 1e-6), bottom], out = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], H = cuts[i + 1] - a, k = Math.max(1, Math.ceil((n * H) / (bottom - top) - 1e-9));
    for (let j = 0; j < k; j++) out.push({ z: a + (H * (j + 0.5)) / k, h: H / k });
  }
  return out;
}

// The stress on a consolidating soil's compression line at which its strain (change in void ratio) reaches e,
// starting from `a` = { s, e, sp }: the inverse of voidRatioChange.
function stressAt(l, a, e) {
  const Cc = +l.Cc || 0, Cr = +l.Cr || 0, x = e - a.e;
  const room = a.s < a.sp ? Cr * log10(a.sp / a.s) : 0;
  if (x <= room) return Cr > 0 ? Math.min(Math.max(a.s, a.sp), a.s * 10 ** (x / Cr)) : a.s;
  return Cc > 0 ? Math.max(a.s, a.sp) * 10 ** ((x - room) / Cc) : Math.max(a.s, a.sp);
}

/**
 * Settlement at plan point (px, py).
 * Returns the sub-layer rows (for the final stage), totals per layer and per
 * stage, and `at(t)` for the settlement at any time.
 */
export function computePoint(project, px, py, opts = {}) {
  const layers = profileAt(project, px, py);
  const method = project.method || "boussinesq";
  const wt = Math.max(0, num(project.waterTable));
  const nSub = Math.max(1, Math.round(num(opts.subLayers) || num(project.subLayers) || 10));
  const stages = opts.stages || prepare(project), last = stages.length - 1;
  const tops = layerTops(layers);
  const levels = [...new Set(stages.flatMap((g) => (g.added || g.rects).map((q) => q.zf || 0)))].sort((a, b) => a - b);
  const turns = stages.some((g) => g.unloads);
  const rows = [];
  // base: the consolidation reached when a stage takes stress off, which is where that stage starts from
  const perLayer = layers.map((l, i) => ({
    index: i, name: l.name, layer: l, top: tops[i], bottom: tops[i] + (+l.thickness || 0),
    immediate: 0, primary: 0, creep: 0,
    stage: stages.map((g) => ({ immediate: 0, primary: 0, base: g.unloads ? 0 : null })),
  }));

  layers.forEach((l, li) => {
    const H = +l.thickness || 0;
    if (!(H > 0)) return;
    const nu = +l.nu || 0, E0 = +l.E || 0, Einc = num(l.Einc);
    const lr = perLayer[li];
    const useMv = l.consolidating && l.model === "mv", janbu = l.stiffness === "janbu", col = l.columns && l.columns.on ? l.columns : null;
    const wet = l.collapse && l.collapse.on ? Math.max(0, num(l.collapse.t)) : Infinity;
    // how far each stage's increase has consolidated by the start of each later one
    const U = turns && l.consolidating ? stages.map((g) => stages.map((f) => (g.t > f.t ? layerDegree(l, g.t - f.t) : 0))) : null;
    for (const { z, h } of cutLayer(tops[li], tops[li] + H, levels, nSub)) {
      const st = initialStress(layers, wt, z), s0 = st.eff;
      const E = E0 > 0 ? Math.max(1, E0 + Einc * (z - tops[li])) : 0;
      const M = janbu ? (num(l.mj) > 0 && s0 > 0 ? janbuModulus(+l.mj, num(l.j, 0.5), s0) : 0) : E > 0 ? constrainedModulus(E, nu) : 0;
      const sp = l.consolidating && !useMv ? s0 * Math.max(1, +l.OCR || 1) + Math.max(0, +l.POP || 0) : null;
      const n = col ? columnFactor(col, M > 0 ? (num(col.E) * 1000) / M : 0) : 1;
      // change of void ratio to settlement (mv works in strain directly)
      const each = h / n / (useMv ? 1 : 1 + (+l.e0 || 0));
      let ds = 0, dw = 0, row = null, target = 0, collapsed = 0;
      let from = { s: s0, e: 0, sp }, base = 0, since = 0;
      const steps = [];
      stages.forEach((sg, si) => {
        ds += deltaSigma(sg.added || sg.rects, px, py, z, method, nu);
        // lower water adds its drop in pore pressure to the soil, less the water that drains out above
        if (sg.water !== undefined && sg.water !== wt) dw = initialStress(layers, sg.water, z).eff - s0; else dw = 0;
        const sf = s0 + ds + dw;
        const eps = janbu ? (s0 > 0 ? janbuStrain(num(l.mj), num(l.j, 0.5), s0, sf) : 0) : M > 0 ? (ds + dw) / M : 0;
        if (sg.t >= wet) collapsed = Math.max(collapsed, collapseStrain(l.collapse, sf));
        const imm = ((eps + collapsed) * h) / n;
        if (l.consolidating && s0 > 0) {
          if (sg.unloads) {
            // where the soil has got to by now, by strain, and the stress that goes with it
            let e = base;
            for (let k = since; k < si; k++) e += U[si][k] * steps[k];
            if (!useMv) { const s = stressAt(l, from, e); from = { s, e, sp: Math.max(from.sp, s) }; }
            lr.stage[si].base += e * each;
            base = target = e; since = si;
          }
          const to = useMv ? (num(l.mv) / 1000) * (ds + dw) : from.e + voidRatioChange(l, from.s, sf, from.sp);   // mv in m²/MN
          steps[si] = to - target;
          target = to;
        }
        const cons = target * each;
        lr.stage[si].immediate += imm;
        lr.stage[si].primary += cons;
        if (si === last) {
          row = { layer: li, name: l.name, z, h, u0: st.u, sv0: s0, dsig: ds + dw, dload: ds, svf: sf, sp,
                  epsImm: h > 0 ? imm / h : 0, epsCons: h > 0 ? cons / h : 0, sImm: imm, sCons: cons, de: useMv ? 0 : target };
          lr.immediate += imm;
          lr.primary += cons;
          if (l.consolidating && cons > 0) {
            // Cα/Cc is a constant of the soil (Mesri and Castro 1987): where the soil stays
            // overconsolidated, or a preload has left it so, it is on the Cr line and creeps by Cα·Cr/Cc.
            const onCr = !useMv && sf <= from.sp + 1e-9 && +l.Cc > 0 ? Math.min(1, Math.max(0, +l.Cr || 0) / +l.Cc) : 1;
            lr.creep += (((onCr * (+l.Ca || 0)) / (1 + (+l.e0 || 0) - row.de)) * h) / n;
          }
        }
      });
      if (row) rows.push(row);
    }
    lr.t95 = l.consolidating ? timeTo(l, 0.95) : 0;
  });

  const res = {
    x: px, y: py, rows, layers: perLayer, subLayers: nSub,
    stages: stages.map((s) => ({ t: s.t, n: s.loads.length })),
    immediate: perLayer.reduce((a, b) => a + b.immediate, 0),
    primary: perLayer.reduce((a, b) => a + b.primary, 0),
  };
  res.at = (t) => settlementAt(res, t);
  return res;
}

/**
 * The same, with the sub-layers refined until the final settlement changes by
 * less than `tol` (0.5%) from one refinement to the next. The result says how
 * many it took and whether it got there.
 */
export function computeConverged(project, px, py, opts = {}) {
  const stages = opts.stages || prepare(project), tol = opts.tol || 0.005, max = opts.max || 96;
  let n = 4, prev = null, res = null, change = Infinity;
  const steps = [];
  for (;;) {
    res = computePoint(project, px, py, { stages, subLayers: n });
    const total = res.immediate + res.primary;
    steps.push({ n, total });
    if (prev !== null) {
      change = Math.abs(total - prev) / Math.max(Math.abs(total), 1e-6);
      if (change < tol || Math.abs(total - prev) < 5e-5) { res.converged = true; break; }
    }
    if (n * 2 > max) { res.converged = prev === null ? false : change < 4 * tol; break; }
    prev = total; n *= 2;
  }
  res.steps = steps; res.change = Number.isFinite(change) ? change : 0;
  return res;
}

/** computePoint with the project's own setting: a number, or automatic. */
export function solvePoint(project, px, py, opts = {}) {
  return num(project.subLayers) >= 1 ? Object.assign(computePoint(project, px, py, opts), { converged: null }) : computeConverged(project, px, py, opts);
}

/** Settlement components at time t (years) for a computePoint result. */
export function settlementAt(res, t) {
  const out = { t, immediate: 0, primary: 0, secondary: 0, U: 0 };
  const last = res.stages.length ? res.stages[res.stages.length - 1].t : 0;
  let primaryFinal = 0;
  for (const lr of res.layers) {
    const l = lr.layer;
    let prevP = 0, imm = 0, prim = 0;
    res.stages.forEach((sg, si) => {
      const s = lr.stage[si];
      if (t < sg.t) return;
      imm = s.immediate;
      if (l.consolidating) {
        if (s.base !== null && s.base !== undefined) prim = prevP = s.base; // stress came off: it goes on from here
        prim += (t > sg.t ? layerDegree(l, t - sg.t) : 0) * (s.primary - prevP);
      }
      prevP = s.primary;
    });
    out.immediate += imm; out.primary += prim;
    primaryFinal += lr.primary;
    // Creep starts when this layer is 95% through primary consolidation under the last stage.
    const tp = last + Math.max(lr.t95 || 0, 1e-3);
    if (l.consolidating && lr.creep > 0 && t > tp) out.secondary += lr.creep * log10(t / tp);
  }
  out.U = Math.abs(primaryFinal) > 1e-12 ? Math.min(1, Math.max(0, out.primary / primaryFinal)) : 1; // a preload can take it past the end
  out.total = out.immediate + out.primary + out.secondary;
  return out;
}

/** Settlement with time on a log scale from tMin to tMax: [{t, ...}]. */
export function timeCurve(res, tMax, n = 120) {
  const tMin = Math.min(1e-3, tMax / 1000);
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(settlementAt(res, tMin * Math.pow(tMax / tMin, i / n)));
  // put each stage's step on the curve
  for (const s of res.stages) if (s.t > tMin && s.t < tMax) pts.push(settlementAt(res, s.t * (1 - 1e-9)), settlementAt(res, s.t));
  return pts.sort((a, b) => a.t - b.t);
}

/** Total settlement on a regular plan grid at time t. */
export function settlementGrid(project, g, t, onRow) {
  const stages = prepare(project);
  const { nx, ny } = g;
  const values = new Float64Array(nx * ny);
  let min = Infinity, max = -Infinity;
  const subLayers = gridSubLayers(project);
  for (let j = 0; j < ny; j++) {
    const y = g.y1 + ((g.y2 - g.y1) * j) / (ny - 1);
    for (let i = 0; i < nx; i++) {
      const x = g.x1 + ((g.x2 - g.x1) * i) / (nx - 1);
      const v = settlementAt(computePoint(project, x, y, { stages, subLayers }), t).total;
      values[j * nx + i] = v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (onRow) onRow((j + 1) / ny);
  }
  return { ...g, values, min, max, t };
}

/** Sub-layers for the many points of the plan: the project's own number, or what the foundations needed, within reason. */
export const gridSubLayers = (project, found) => Math.max(4, Math.min(num(project.subLayers) || found || 10, 24));

/** Δσz on a vertical section, for the stress bulbs. `along` "x": the section
 *  runs along x at y = at; "y": along y at x = at. */
export function stressSection(project, along, at, a1, a2, depth, nx = 61, nz = 41) {
  const stages = prepare(project), rects = (stages.filter((g) => g.rects.length).at(-1) || stages.at(-1)).rects;
  const method = project.method || "boussinesq";
  // Poisson's ratio at each point: the layer it is in, where the section passes
  const columns = Array.from({ length: nx }, (_, i) => { const u = a1 + ((a2 - a1) * i) / (nx - 1), layers = along === "y" ? profileAt(project, at, u) : profileAt(project, u, at); return { layers, tops: layerTops(layers) }; });
  const nuAt = (z, i) => { const { layers, tops } = columns[i]; let nu = 0.3; layers.forEach((l, k) => { if (z >= tops[k] && +l.thickness > 0) nu = +l.nu || 0; }); return nu; };
  const values = new Float64Array(nx * nz);
  for (let k = 0; k < nz; k++) {
    const z = Math.max(0.02, (depth * k) / (nz - 1));
    for (let i = 0; i < nx; i++) {
      const u = a1 + ((a2 - a1) * i) / (nx - 1);
      values[k * nx + i] = along === "y" ? deltaSigma(rects, at, u, z, method, nuAt(z, i)) : deltaSigma(rects, u, at, z, method, nuAt(z, i));
    }
  }
  return { nx, nz, x1: a1, x2: a2, depth, values };
}

/**
 * Each foundation's settlement at the points it is judged at, ready to be read
 * at any time with `summarize`. Every point is refined until it converges by
 * itself (or uses the project's own number of sub-layers), so the verdict does
 * not depend on where the query point is.
 */
export function foundationResults(project, opts = {}) {
  const stages = opts.stages || prepare(project);
  return (project.loads || []).map((l, index) => {
    if (l.on === false || (opts.only !== undefined && index !== opts.only)) return { index, load: l, off: true };
    let subLayers = 0, change = 0, converged = true;
    const at = ([x, y]) => {
      const r = opts.subLayers ? computePoint(project, x, y, { stages, subLayers: opts.subLayers }) : solvePoint(project, x, y, { stages });
      subLayers = Math.max(subLayers, r.subLayers);
      if (r.converged === false) { converged = false; change = Math.max(change, r.change); }
      return r;
    };
    const p = checkPoints(l);
    const out = {
      index, load: l, centre: at(p.centre),
      edges: p.edge.map((e) => ({ q: e, res: at(e), d: Math.hypot(e[0] - p.centre[0], e[1] - p.centre[1]) })),
      rigid: l.rigid && p.rigid ? p.rigid.map((q) => ({ q, res: at(q) })) : null,
    };
    return { ...out, subLayers, change, converged };
  });
}

// The plane s = mean + gx·(x − cx) + gy·(y − cy) that fits the settlements best, (cx, cy) being the middle of the points.
function fitPlane(pts) {
  let xx = 0, xy = 0, yy = 0, xs = 0, ys = 0;
  const avg = (f) => pts.reduce((a, p) => a + f(p), 0) / pts.length;
  const mean = avg((p) => p.s), cx = avg((p) => p.q[0]), cy = avg((p) => p.q[1]);
  for (const p of pts) {
    const x = p.q[0] - cx, y = p.q[1] - cy;
    xx += x * x; xy += x * y; yy += y * y; xs += x * (p.s - mean); ys += y * (p.s - mean);
  }
  const det = xx * yy - xy * xy;
  return det > 1e-12 ? { mean, gx: (xs * yy - ys * xy) / det, gy: (ys * xx - xs * xy) / det, cx, cy } : { mean, gx: 0, gy: 0, cx, cy };
}

/**
 * How each foundation has settled at time t: at its centre, around its edge,
 * or as a rigid body; the differential settlement across it and its tilt.
 * A foundation built later is judged on what it settles from then on: ground
 * that moved before it was there does not strain it. `governing` is the largest
 * movement either way: negative where the foundation heaves.
 */
export function summarize(results, t) {
  return results.map((f) => {
    const l = f.load, base = { index: f.index, name: l.name, type: l.type };
    if (f.off) return { ...base, off: true };
    const t0 = start(l), late = t < t0, gone = t >= removedAt(l);
    const read = (res) => (late ? 0 : settlementAt(res, t).total - (t0 > 0 ? settlementAt(res, t0 * (1 - 1e-9)).total : 0));
    const centre = read(f.centre);
    const depth = foundingDepth(l);
    const furthest = (max, min) => (-min > max ? min : max);
    if (f.rigid) {
      // A rigid body settles evenly and tilts as the plane through its characteristic points.
      const { mean: rigid, gx, gy, cx, cy } = fitPlane(f.rigid.map((x) => ({ q: x.q, s: read(x.res) })));
      const rim = f.edges.map((e) => rigid + gx * (e.q[0] - cx) + gy * (e.q[1] - cy));
      const max = Math.max(rigid, ...rim), min = Math.min(rigid, ...rim);
      return { ...base, late, gone, depth, centre, max, min, diff: max - min, tilt: Math.hypot(gx, gy), rigid, governing: furthest(max, min) };
    }
    const edges = f.edges.map((e) => ({ s: read(e.res), d: e.d }));
    const all = [centre, ...edges.map((e) => e.s)];
    const max = Math.max(...all), min = Math.min(...all);
    let tilt = 0;
    for (const e of edges) if (e.d > 1e-6) tilt = Math.max(tilt, Math.abs(centre - e.s) / e.d);
    return { ...base, late, gone, depth, centre, max, min, diff: max - min, tilt, rigid: null, governing: furthest(max, min) };
  });
}

export const foundationSummary = (project, t, opts = {}) => summarize(foundationResults(project, opts), t);

/**
 * Differential settlement between neighbouring foundations: for each one, the
 * steepest slope to another foundation (difference in settlement over the
 * distance between their centres). This is the angular distortion of a frame.
 * Loads stacked on one another (stages of a fill) and loads not there yet are left out.
 */
export function betweenFoundations(project, summary) {
  const live = summary.filter((f) => !f.off && !f.late && !f.gone);
  const shape = live.map((f) => outline(project.loads[f.index])[0] || []);
  const c = (f) => checkPoints(project.loads[f.index]).centre;
  let worst = { tilt: 0, a: null, b: null, diff: 0 };
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const [x1, y1] = c(live[i]), [x2, y2] = c(live[j]), d = Math.hypot(x1 - x2, y1 - y2);
    if (!(d > 1e-6) || insidePolygon(shape[i], [x2, y2]) || insidePolygon(shape[j], [x1, y1])) continue;
    const sa = live[i].rigid ?? live[i].centre, sb = live[j].rigid ?? live[j].centre;
    const tilt = Math.abs(sa - sb) / d;
    if (tilt > worst.tilt) worst = { tilt, a: live[i].name, b: live[j].name, diff: Math.abs(sa - sb), d };
  }
  return worst;
}

/**
 * What the answer depends on most: one foundation's settlement at time t with
 * each input in turn made `share` smaller and larger. Returns { base, rows:
 * [{ name, low, high }] } in m, the widest first; `low` goes with the smaller input.
 */
export function sensitivity(project, index, t, share = 0.25) {
  const copy = () => JSON.parse(JSON.stringify(project));
  const read = (p) => foundationSummary(p, t, { only: index, subLayers: 16 })[index].governing;
  const base = read(project), rows = [];
  const vary = (name, change) => {
    const at = (f) => { const p = copy(); return change(p, f) === false ? base : read(p); };
    const low = at(1 - share), high = at(1 + share);
    if (Math.abs(low - base) > 5e-5 || Math.abs(high - base) > 5e-5) rows.push({ name, low, high });
  };
  project.layers.forEach((l, i) => {
    const n = l.name || `Layer ${i + 1}`, on = (key, label, floor = 0) => { if (num(l[key]) > floor) vary(`${label}, ${n}`, (p, f) => { p.layers[i][key] = Math.max(floor, l[key] * f); }); };
    if (l.stiffness === "janbu") on("mj", "Janbu m"); else on("E", "Stiffness E");
    if (l.consolidating && l.model === "mv") on("mv", "mv");
    else if (l.consolidating) { on("Cc", "Cc"); on("Cr", "Cr"); on("e0", "Void ratio e0"); vary(`OCR, ${n}`, (p, f) => { p.layers[i].OCR = Math.max(1, Math.max(1, num(l.OCR)) * f); }); }
    if (l.consolidating) { on("cv", "cv"); on("Ca", "Creep Cα"); }
  });
  if (num(project.waterTable) > 0) vary("Depth to the water table", (p, f) => { p.waterTable = project.waterTable * f; });
  const load = project.loads[index], key = { pad: "P", strip: "w", building: "perStorey", pilegroup: "Q", embankment: "gamma", field: null }[load.type] ?? (load.type === "field" ? null : "q");
  if (key) vary(`Load, ${load.name}`, (p, f) => { p.loads[index][key] = load[key] * f; if (load.type === "building") p.loads[index].extra = num(load.extra) * f; });
  rows.sort((a, b) => Math.abs(b.high - b.low) - Math.abs(a.high - a.low));
  return { base, rows };
}
