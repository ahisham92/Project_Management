// Settlement of foundations on sand straight from site tests, as a second
// opinion on the elastic calculation: Schmertmann (1978) from cone resistance
// and Burland and Burbidge (1985) from SPT blow counts.
//
// Units: m, kPa, years; qc in MPa; settlement in m.

import { initialStress, layerTops } from "./settlement.js";
import { grossPressure, foundingDepth } from "./stress.js";
import { bearingShape } from "./bearing.js";
import { under } from "./ground.js";

const num = (v) => (Number.isFinite(+v) ? +v : 0);
const FOR = new Set(["pad", "strip", "rect", "building", "circle"]);

// The parts of the layers between two depths: [{ layer, a, b }].
function between(layers, from, to) {
  const tops = layerTops(layers);
  return layers.map((layer, i) => ({ layer, a: Math.max(from, tops[i]), b: Math.min(to, tops[i] + num(layer.thickness)) })).filter((x) => x.b - x.a > 1e-9);
}

/**
 * Schmertmann, Hartman and Brown (1978): s = C1·C2·Δq·Σ(Iz/E)·Δz, with E =
 * 2.5·qc under a square and 3.5·qc under a long strip, in between by L/B.
 */
export function schmertmann(project, l, t) {
  project = under(project, l);
  const layers = project.layers || [], shape = bearingShape(l), Df = foundingDepth(l), wt = num(project.waterTable);
  const { B, L } = shape, k = Math.min(1, Math.max(0, (L / B - 1) / 9));
  const depth = (2 + 2 * k) * B, zp = (0.5 + 0.5 * k) * B, I0 = 0.1 + 0.1 * k;
  const s0 = initialStress(layers, wt, Df), dq = grossPressure(l) - s0.total;
  if (!(dq > 0)) return { why: "it weighs no more than the soil dug out" };
  const Ip = 0.5 + 0.1 * Math.sqrt(dq / Math.max(1, initialStress(layers, wt, Df + zp).eff));
  const Iz = (z) => (z <= zp ? I0 + ((Ip - I0) * z) / zp : Math.max(0, (Ip * (depth - z)) / (depth - zp)));
  const parts = between(layers, Df, Df + depth);
  if (parts.some((x) => x.layer.consolidating)) return { why: "there is clay or silt within its reach" };
  if (parts.some((x) => !(num(x.layer.qc) > 0))) return { why: "a sand within its reach has no cone resistance qc" };
  if (!parts.length || parts.at(-1).b < Df + depth - 1e-6) return { why: `the soil is described to less than ${(Df + depth).toFixed(1)} m` };
  let sum = 0;
  for (const { layer, a, b } of parts) {
    const E = (2.5 + k) * layer.qc * 1000, n = Math.max(1, Math.ceil((b - a) / (0.02 * B))), h = (b - a) / n;
    for (let i = 0; i < n; i++) sum += (Iz(a - Df + h * (i + 0.5)) / E) * h;
  }
  const C1 = Math.max(0.5, 1 - (0.5 * s0.eff) / dq), C2 = 1 + 0.2 * Math.log10(Math.max(0.1, t) / 0.1);
  return { s: C1 * C2 * dq * sum, C1, C2, Ip, depth, dq };
}

/**
 * Burland and Burbidge (1985): s = fs·fl·ft·(q' − ⅔·σ'v0)·B^0.7·1.71 / N^1.4 in
 * mm, σ'v0 being the pressure the soil at the base has carried before; a third
 * of the compressibility below it.
 */
export function burlandBurbidge(project, l, t) {
  project = under(project, l);
  const layers = project.layers || [], { B, L } = bearingShape(l), Df = foundingDepth(l), wt = num(project.waterTable);
  const at = initialStress(layers, wt, Df), q = grossPressure(l) - at.u, zi = B < 3 ? B : B ** 0.75;
  if (!(q > 0)) return { why: "the water lifts more than it weighs" };
  const parts = between(layers, Df, Df + zi);
  if (parts.some((x) => x.layer.consolidating)) return { why: "there is clay or silt within its reach" };
  if (parts.some((x) => !(num(x.layer.N) > 0))) return { why: "a sand within its reach has no SPT blow count N" };
  const H = parts.reduce((a, x) => a + x.b - x.a, 0);
  if (!(H > 0)) return { why: "there is no soil under it" };
  const N = parts.reduce((a, x) => a + x.layer.N * (x.b - x.a), 0) / H, Ic = 1.71 / N ** 1.4;
  const r = L / B, fs = ((1.25 * r) / (r + 0.25)) ** 2, fl = H < zi - 1e-9 ? (H / zi) * (2 - H / zi) : 1, ft = t >= 3 ? 1 + 0.3 + 0.2 * Math.log10(t / 3) : 1;
  const load = q > at.eff ? q - (2 / 3) * at.eff : q / 3;
  return { s: (fs * fl * ft * load * B ** 0.7 * Ic) / 1000, N, zi, fs, fl, ft };
}

/** Both methods for every foundation they were made for, in the order of the loads; null for the rest. */
export const empiricalAll = (project, t) => (project.loads || []).map((l) => {
  if (l.on === false || !FOR.has(l.type) || !(bearingShape(l)?.B > 0)) return null;
  return { cone: schmertmann(project, l, t), spt: burlandBurbidge(project, l, t) };
});
