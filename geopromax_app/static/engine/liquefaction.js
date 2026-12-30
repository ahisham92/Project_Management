// Liquefaction in an earthquake: whether loose sand below the water loses its
// strength, and how much the ground settles as it drains afterwards. From cone
// tests or SPT blow counts, by Boulanger and Idriss (2014) for the triggering
// and Idriss and Boulanger (2008) for the strains.
//
// The ground is taken level and free of loads. Units: m, kPa; settlement in m.

import { initialStress, layerTops } from "./settlement.js";
import { interpret } from "./cpt.js";
import { profileAt } from "./ground.js";

const PA = 101.325, DEEPEST = 20;
const num = (v, d = 0) => (Number.isFinite(+v) && v !== null && v !== "" ? +v : d);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Stress reduction with depth (Idriss 1999). */
export const rd = (z, M) => Math.exp(-1.012 - 1.126 * Math.sin(z / 11.73 + 5.133) + (0.106 + 0.118 * Math.sin(z / 11.28 + 5.142)) * M);
/** The stress ratio the shaking brings. */
export const csr = (z, sv, sve, amax, M) => 0.65 * (sv / sve) * amax * rd(z, M);

/** The two tests in one form: the resistance curve and the strains for each. */
export const CONE = {
  crr: (q) => Math.exp(q / 113 + (q / 1000) ** 2 - (q / 140) ** 3 + (q / 137) ** 4 - 2.8),
  m: (q) => 1.338 - 0.249 * clamp(q, 21, 254) ** 0.264,
  fines: (q, FC) => (11.9 + q / 14.6) * Math.exp(1.63 - 9.7 / (FC + 2) - (15.7 / (FC + 2)) ** 2),
  msfMax: (q) => Math.min(2.2, 1.09 + (q / 180) ** 3),
  cs: (q) => 1 / (37.3 - 8.27 * Math.min(q, 211) ** 0.264),
  limit: (q) => 1.859 * Math.max(0, 2.163 - 0.478 * q ** 0.264) ** 3,
  fa: (q) => { const x = Math.max(69, q) ** 0.264; return -11.74 + 8.34 * x - 1.371 * x * x; },
  volume: (q) => 1.5 * Math.exp(2.551 - 1.147 * Math.max(21, q) ** 0.264),
};
export const BLOWS = {
  crr: (n) => Math.exp(n / 14.1 + (n / 126) ** 2 - (n / 23.6) ** 3 + (n / 25.4) ** 4 - 2.8),
  m: (n) => 0.784 - 0.0768 * Math.sqrt(Math.min(n, 46)),
  fines: (n, FC) => Math.exp(1.63 + 9.7 / (FC + 0.01) - (15.7 / (FC + 0.01)) ** 2),
  msfMax: (n) => Math.min(2.2, 1.09 + (n / 31.5) ** 2),
  cs: (n) => 1 / (18.9 - 2.55 * Math.sqrt(Math.min(n, 37))),
  limit: (n) => 1.859 * Math.max(0, 1.1 - Math.sqrt(n / 46)) ** 3,
  fa: (n) => 0.032 + 0.69 * Math.sqrt(Math.max(7, n)) - 0.13 * Math.max(7, n),
  volume: (n) => 1.5 * Math.exp(-0.369 * Math.sqrt(n)),
};

/** The clean-sand resistance at one atmosphere: overburden and fines corrections, found together. */
export function cleanSand(kind, value, sve, FC) {
  let cs = value;
  for (let i = 0; i < 60; i++) {
    const v1 = value * Math.min(1.7, (PA / Math.max(1, sve)) ** Math.max(0.264, kind.m(cs))), next = v1 + kind.fines(v1, FC);
    if (Math.abs(next - cs) < 1e-6) { cs = next; break; }
    cs = next;
  }
  return Math.max(0.1, cs);
}

/** Safety against liquefaction for a clean-sand resistance, 5 at most. */
export function safety(kind, cs, sve, ratio, M) {
  const msf = 1 + (kind.msfMax(cs) - 1) * (8.64 * Math.exp(-M / 4) - 1.325);
  const ks = Math.min(1.1, 1 - Math.min(0.3, kind.cs(cs)) * Math.log(Math.max(1, sve) / PA));
  return Math.min(5, (Math.min(2, kind.crr(cs)) * msf * ks) / Math.max(1e-9, ratio));
}

/** Volumetric strain as the sand settles again after the shaking. */
export function strain(kind, cs, FS) {
  const lim = kind.limit(cs), fa = kind.fa(cs);
  const shear = FS >= 2 ? 0 : FS <= fa ? lim : Math.min(lim, (0.035 * (2 - FS) * (1 - fa)) / (FS - fa));
  return kind.volume(cs) * Math.min(0.08, shear);
}

/** The cone test nearest to a plan point, or null. */
export const nearestCpt = (project, x, y) => (project.cpts || []).filter((c) => c.on !== false && c.rows?.length).reduce((a, c) => { const d = Math.hypot(num(c.x) - x, num(c.y) - y); return !a || d < a.d ? { cpt: c, d } : a; }, null);

/**
 * The ground under a plan point in the project's earthquake, down to 20 m:
 * { from, rows, s, lpi, worst, missing }. The nearest cone test is used when
 * there is one, else the layers' SPT blow counts. `lpi` is Iwasaki's index;
 * `missing` names the sands below water that have no test to judge them by.
 */
export function liquefactionAt(project, x, y) {
  const Q = project.quake || {}, M = num(Q.M, 7.5), amax = Math.max(0, num(Q.amax)), test = Math.max(0, num(project.waterTable)), wt = Math.max(0, num(Q.wt, test));
  const near = nearestCpt(project, x, y), rows = [], missing = new Set();
  const judge = (kind, r, value, FC) => {
    const cs = cleanSand(kind, value, r.sveTest, FC), ratio = csr(r.z, r.sv, r.sve, amax, M), FS = safety(kind, cs, r.sve, ratio, M);
    rows.push({ z: r.z, h: r.h, name: r.name, cs, csr: ratio, FS, ev: strain(kind, cs, FS), judged: true, Ic: r.Ic });
  };
  const skip = (r, why) => rows.push({ z: r.z, h: r.h, name: r.name, FS: null, ev: 0, judged: false, why, Ic: r.Ic });
  let reach = 0;
  if (near) {
    for (const r of interpret(near.cpt, test)) {
      if (r.z > DEEPEST) break;
      reach = r.top + r.h;
      const u = Math.max(0, r.z - wt) * 9.81, p = { ...r, sveTest: r.sve, sve: Math.max(1, r.sv - u) };
      if (r.z <= wt) skip(p, "above water"); else if (r.Ic >= 2.6) skip(p, "clay");
      else judge(CONE, p, r.qt / PA, clamp(80 * (r.Ic + num(Q.cfc)) - 137, 0, 100));
    }
  } else {
    const layers = profileAt(project, x, y), tops = layerTops(layers);
    layers.forEach((l, i) => {
      const H = Math.min(num(l.thickness), DEEPEST - tops[i]);
      if (!(H > 0)) return;
      reach = tops[i] + H;
      // cut at the water, so that no slice is half in it
      for (const [a, b] of wt > tops[i] && wt < tops[i] + H ? [[tops[i], wt], [wt, tops[i] + H]] : [[tops[i], tops[i] + H]]) {
        const n = Math.max(1, Math.ceil((b - a) / 0.25)), h = (b - a) / n;
        for (let k = 0; k < n; k++) {
          const z = a + h * (k + 0.5), st = initialStress(layers, wt, z), p = { z, h, name: l.name, sv: st.total, sve: Math.max(1, st.eff), sveTest: Math.max(1, initialStress(layers, test, z).eff) };
          if (z <= wt) skip(p, "above water"); else if (l.consolidating) skip(p, "clay");
          else if (["rock", "mudstone", "chalk", "soundRock"].includes(l.preset)) skip(p, "rock");
          else if (!(num(l.N) > 0)) { skip(p, "no test"); missing.add(l.name); }
          else judge(BLOWS, p, num(l.N), Math.max(0, num(l.FC, 5)));
        }
      }
    });
  }
  let s = 0, lpi = 0, worst = null;
  for (const r of rows) {
    s += r.ev * r.h;
    if (r.judged) { lpi += Math.max(0, 1 - r.FS) * (10 - 0.5 * r.z) * r.h; if (!worst || r.FS < worst.FS) worst = r; }
  }
  return { from: near ? { kind: "cpt", name: near.cpt.name, d: near.d } : { kind: "spt" }, rows, s, lpi, worst, missing: [...missing], reach };
}

/** Things to say about the earthquake check, in the shape of the other checks. `found` is one result per load, null for those switched off. */
export function quakeChecks(project, found) {
  const Q = project.quake || {}, out = [], live = (found || []).filter(Boolean);
  if (!Q.on) return out;
  if (!(num(Q.M) >= 5 && num(Q.M) <= 9)) out.push({ level: "warning", text: "The earthquake's magnitude should be between 5 and 9: the method was made for those." });
  if (!(num(Q.amax) > 0)) out.push({ level: "warning", text: "The earthquake has no ground acceleration, so nothing liquefies." });
  const missing = [...new Set(live.flatMap((r) => r.missing))];
  if (missing.length) out.push({ level: "warning", text: `Liquefaction is not checked in ${missing.join(", ")}: give the layer an SPT blow count N, or bring in a cone test.` });
  const worst = live.reduce((a, r) => (r.worst && (!a || r.worst.FS < a.worst.FS) ? r : a), null), need = num(Q.fs, 1.25);
  if (worst && worst.worst.FS < need) out.push({ level: "warning", text: `In the earthquake the safety against liquefaction falls to ${worst.worst.FS.toFixed(2)} at ${worst.worst.z.toFixed(1)} m, under the ${need} asked for.${worst.worst.FS < 1 ? " The sand there loses most of its strength: foundations above it can also sink or tilt while it lasts, which is not counted here. Improve the ground or found below it." : ""}` });
  const far = live.find((r) => r.from.kind === "cpt" && r.from.d > 50);
  if (far) out.push({ level: "warning", text: `The nearest cone test, ${far.from.name}, is ${Math.round(far.from.d)} m from a foundation. The ground there may differ.` });
  if (live.some((r) => r.reach < DEEPEST - 1 && r.rows.at(-1)?.judged)) out.push({ level: "info", text: "The sand goes on below the deepest test or layer. Liquefaction is usually checked down to 20 m." });
  return out;
}

/** How serious an index is (Iwasaki et al. 1982). */
export const lpiWord = (v) => (v <= 0 ? "none" : v <= 5 ? "low" : v <= 15 ? "high" : "very high");
