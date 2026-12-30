// Talus — the verification suite. The same checks run in CI (node --test) and on
// the app's Verification page, so anybody challenging a number can rerun them.
//
// Closed-form checks are solved by hand here, independently of the engine's
// slicing, and must agree to tight tolerances. Published benchmarks must fall
// within the spread that the reference software itself reports.

import { prepare, buildSlices, factors, valueOf, refineHB, yAt } from "./lem.js";
import { criticalCircle, circleSlip, jointSearch } from "./search.js";
import { wedge, wedgeChart } from "./wedge.js";
import { arcY, mirror } from "./geometry.js";
import { rockArmour, accropode, concreteUnit, shoaling, toe, vanDerMeerNs, waveParams } from "./armour.js";
import { newmark } from "./analyse.js";
import { hoekBrown, hbTangent, hbEquivalent } from "./materials.js";
import { probabilistic, normCdf } from "./prob.js";
import { seepage } from "./seep.js";
import { stagedStrength } from "./drawdown.js";
import { strengthReduction } from "./fem.js";

const D = Math.PI / 180;

/** Planar wedge through the toe of a 1:1 slope (crest on the right in the user frame). */
function wedgeModel(extra = {}) {
  return {
    ground: [[-20, 0], [0, 0], [10, 10], [30, 10]], bottom: -20,
    layers: [{ mat: { name: "soil", gamma: 20, gsat: 20, c: 5, phi: 30 } }],
    face: { toe: [0, 0], crest: [10, 10] }, ...extra,
  };
}
const WEDGE = mirror([[0, 0], [20, 10]]);   // slip plane from toe (0,0) to (20,10), engine frame
const TH = Math.atan(0.5), WW = 20 * 50, LL = Math.sqrt(500);

/** The circle's ground crossings (engine frame) found by fine bisection. */
function crossings(groundFn, circle) {
  const xs = [];
  const f = (x) => groundFn(x) - arcY(circle, x);
  const a = circle.xc - circle.R + 1e-9, b = circle.xc + circle.R - 1e-9, N = 4000;
  let x0 = a, f0 = f(a);
  for (let i = 1; i <= N; i++) {
    const x1 = a + (b - a) * i / N, f1 = f(x1);
    if (Number.isFinite(f0) && Number.isFinite(f1) && (f0 <= 0) !== (f1 <= 0)) {
      let lo = x0, hi = x1;
      for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if ((f(m) <= 0) === (f0 <= 0)) lo = m; else hi = m; }
      xs.push((lo + hi) / 2);
    }
    x0 = x1; f0 = f1;
  }
  return xs;
}

export const CHECKS = [
  {
    id: "wedge-static", group: "Closed form",
    title: "Planar wedge (Culmann): force equilibrium is exact",
    source: "F = (c L + W cos θ tan φ) / (W sin θ) for a rigid block on one plane",
    run() {
      const P = prepare(wedgeModel());
      const r = factors(P, buildSlices(P, WEDGE, { n: 30 }), null);
      const exact = (5 * LL + WW * Math.cos(TH) * Math.tan(30 * D)) / (WW * Math.sin(TH));
      return { expected: exact, rows: [["Janbu simplified", r.janbu], ["Spencer", valueOf(r, "spencer")], ["Morgenstern-Price", valueOf(r, "mp")]], tol: 1e-9 };
    },
  },
  {
    id: "wedge-seismic", group: "Closed form",
    title: "Planar wedge with horizontal seismic load kh = 0.15",
    source: "F = (c L + W (cos θ − kh sin θ) tan φ) / (W (sin θ + kh cos θ))",
    run() {
      const kh = 0.15;
      const P = prepare(wedgeModel({ seismic: { kh, kv: 0 } }));
      const r = factors(P, buildSlices(P, WEDGE, { n: 30 }), null, ["janbu"]);
      const exact = (5 * LL + WW * (Math.cos(TH) - kh * Math.sin(TH)) * Math.tan(30 * D)) / (WW * (Math.sin(TH) + kh * Math.cos(TH)));
      return { expected: exact, rows: [["Janbu simplified", r.janbu]], tol: 1e-9 };
    },
  },
  {
    id: "wedge-surcharge-anchor", group: "Closed form",
    title: "Planar wedge with crest surcharge and an anchor",
    source: "Block equilibrium along and across the plane with q = 20 kPa over the wedge top and a 100 kN/m anchor at 15° below horizontal",
    run() {
      const q = 20, T = 100, psi = 15 * D;
      // anchor head on the face at (5,5), pointing into the slope
      const P = prepare(wedgeModel({
        strips: [{ x1: 10, x2: 20, q }],
        reinforcement: [{ x: 5, y: 5, angle: 15, length: 40, bond: 10, T, kind: "anchor" }],
      }));
      const r = factors(P, buildSlices(P, WEDGE, { n: 30 }), null, ["janbu"]);
      // by hand, in the user frame: the block moves down the plane towards -x
      const W = WW + q * 10;
      const t = [-Math.cos(TH), -Math.sin(TH)];       // direction of movement
      const nrm = [-Math.sin(TH), Math.cos(TH)];      // normal into the block
      const Tv = [T * Math.cos(psi), -T * Math.sin(psi)]; // into the slope (to +x), downwards
      const drive = W * (-t[1]) + (Tv[0] * t[0] + Tv[1] * t[1]);
      const N = W * nrm[1] - (Tv[0] * nrm[0] + Tv[1] * nrm[1]);
      const exact = (5 * LL + N * Math.tan(30 * D)) / drive;
      return { expected: exact, rows: [["Janbu simplified", r.janbu]], tol: 1e-9 };
    },
  },
  {
    id: "wedge-line-load", group: "Closed form",
    title: "Planar wedge with a line load, vertical and horizontal",
    source: "Block equilibrium with V = 80 kN/m down and H = 30 kN/m towards the face at x = 15 on the crest: F = (c L + ((W+V) cos θ − H sin θ) tan φ) / ((W+V) sin θ + H cos θ)",
    run() {
      const V = 80, H = 30;
      const P = prepare(wedgeModel({ lines: [{ x: 15, fx: -H, fy: -V }] }));
      const r = factors(P, buildSlices(P, WEDGE, { n: 30 }), null);
      const W = WW + V;
      const exact = (5 * LL + (W * Math.cos(TH) - H * Math.sin(TH)) * Math.tan(30 * D)) / (W * Math.sin(TH) + H * Math.cos(TH));
      return { expected: exact, rows: [["Janbu simplified", r.janbu], ["Spencer", valueOf(r, "spencer")], ["Morgenstern-Price", valueOf(r, "mp")]], tol: 1e-9 };
    },
  },
  ...[
    { id: "wedge-pile", title: "Planar wedge with a row of piles",
      source: "Block equilibrium with a 60 kN/m horizontal shear (piles of 120 kN at 2 m) where the plane cuts the piles",
      reinf: [{ kind: "pile", x: 10, y: 10, length: 20, V: 60 }], T: 60 },
    { id: "wedge-grid-pullout", title: "Planar wedge with a geogrid, pull-out governs",
      source: "T = 2 Ci (c Lf + γ tan φ ∫ cover dx) over the 5 m of grid inside the wedge (Ci 0.5): 169.3 kN/m, below the 500 kN/m strength",
      reinf: [{ kind: "grid", y: 5, x0: 5, x1: 30, x: 5, T: 500, Ci: 0.5 }], T: 0.5 * 2 * (5 * 5 + 20 * Math.tan(30 * D) * 12.5) },
  ].map((k) => ({
    id: k.id, group: "Closed form", title: k.title, source: k.source,
    run() {
      const P = prepare(wedgeModel({ reinforcement: k.reinf }));
      const r = factors(P, buildSlices(P, WEDGE, { n: 30 }), null, ["janbu"]);
      // a horizontal force T into the slope (+x in the user frame) on a block moving down the plane
      const t = [-Math.cos(TH), -Math.sin(TH)], nrm = [-Math.sin(TH), Math.cos(TH)];
      const drive = WW * (-t[1]) + k.T * t[0];
      const N = WW * nrm[1] - k.T * nrm[0];
      return { expected: (5 * LL + N * Math.tan(30 * D)) / drive, rows: [["Janbu simplified", r.janbu]], tol: 1e-9 };
    },
  })),
  {
    id: "hb-tangent", group: "Hoek-Brown",
    title: "Hoek-Brown shear strength: the tangent (Balmer) is the slope of the envelope",
    source: "GSI 45, mi 10, σci 25 MPa: τ(σn) from σ1(σ3); dτ/dσn by central differences at σn = 200 kPa equals the tangent tan φ",
    run() {
      const hb = hoekBrown({ GSI: 45, mi: 10, sci: 25, D: 0 });
      const t = hbTangent(hb, 200), h = 0.01;
      const slope = (hbTangent(hb, 200 + h).tau - hbTangent(hb, 200 - h).tau) / (2 * h);
      return { expected: slope, rows: [["tan φ tangent", t.tanphi]], tol: 1e-8 };
    },
  },
  {
    id: "hb-equivalent", group: "Hoek-Brown",
    title: "Hoek-Brown equivalent c', φ' (Hoek et al. 2002) is the least-squares line",
    source: "GSI 30, mi 7, σci 8 MPa, D 0.7, H 10 m: closed-form φ' against a 20 001-point least-squares fit of σ1(σ3) from σt to σ3max",
    run() {
      const hb = hoekBrown({ GSI: 30, mi: 7, sci: 8, D: 0.7 });
      const e = hbEquivalent(hb, 25, 10);
      const { mb, s, a, sigci } = hb, t0 = -s * sigci / mb, N = 20000;
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let i = 0; i <= N; i++) { const x = t0 + (e.s3max - t0) * i / N, y = x + sigci * Math.pow(mb * x / sigci + s, a); sx += x; sy += y; sxx += x * x; sxy += x * y; }
      const n = N + 1, k = (n * sxy - sx * sy) / (n * sxx - sx * sx);
      return { expected: Math.asin((k - 1) / (k + 1)) / D, rows: [["φ' (Hoek 2002)", e.phi]], tol: 1e-3 };
    },
  },
  {
    id: "prob-lognormal", group: "Probabilistic",
    title: "Monte Carlo on a dry sand slope: F is lognormal with the COV of tan φ",
    source: "c = 0, no water, 6 m at 1:2: F ∝ tan φ, so with tan φ lognormal (COV 15%) β = ln(F/√(1+V²)) / √ln(1+V²) and Pf = Φ(−β); 4000 Latin hypercube samples",
    run() {
      const V = 0.15;
      const r = probabilistic({ type: "cut", soil: { preset: "looseSand" }, geom: { H: 6, cot: 2 }, water: { on: false }, load: { q: 0 }, seismic: { on: false } }, { n: 4000, cov: { tanphi: V, gamma: 0 } });
      const beta = Math.log(r.deterministic / Math.sqrt(1 + V * V)) / Math.sqrt(Math.log(1 + V * V));
      return { expected: normCdf(-beta), rows: [["Pf, Monte Carlo", r.pf], ["Pf from the sampled β", r.pfLN]], tol: 0.03 };
    },
  },
  {
    id: "phi0-circle", group: "Closed form",
    title: "Undrained clay (φ = 0) on a given circle: F = su L R / (W d)",
    source: "Moment equilibrium about the centre; arc length and weight moment integrated independently (400 000 strips)",
    run() {
      const su = 40, g = 18;
      const P = prepare({
        ground: [[-30, 0], [0, 0], [20, 10], [60, 10]], bottom: -30,
        layers: [{ mat: { name: "clay", gamma: g, gsat: g, kind: "undrained", su, phi: 0 } }],
        face: { toe: [0, 0], crest: [20, 10] },
      });
      const user = { xc: 8, yc: 22, R: 25 };
      const gU = (x) => (x < 0 ? 0 : x < 20 ? x / 2 : 10);
      const [xa, xb] = (() => { const xs = crossings(gU, user); return [xs[0], xs[xs.length - 1]]; })();
      let M = 0;
      const N = 400000, h = (xb - xa) / N;
      for (let i = 0; i < N; i++) {
        const x = xa + (i + 0.5) * h;
        M += g * Math.max(0, gU(x) - arcY(user, x)) * h * (x - user.xc);
      }
      const a1 = Math.atan2(xa - user.xc, user.yc - arcY(user, xa)), a2 = Math.atan2(xb - user.xc, user.yc - arcY(user, xb));
      const exact = su * user.R * (a2 - a1) * user.R / Math.abs(M);
      const c = { xc: -user.xc, yc: user.yc, R: user.R };
      const cut = buildSlices(P, circleSlip(P, c, -xb, -xa, 400), { n: 400 });
      const r = factors(P, cut, c);
      return { expected: exact, rows: [["Ordinary", r.ordinary], ["Bishop simplified", r.bishop], ["Spencer", valueOf(r, "spencer")], ["Morgenstern-Price", valueOf(r, "mp")]], tol: 1e-4 };
    },
  },
  {
    id: "archimedes", group: "Closed form",
    title: "Submerged slope: water above and pore pressure below equal buoyant weight",
    source: "Hydrostatic water on a closed boundary is buoyancy: γsat with water ≡ (γsat − γw) dry. Exact for force equilibrium; rigorous methods within 0.2% (their interslice assumption sees the water forces)",
    run() {
      const gw = 9.81, gs = 20;
      const ground = [[-30, 0], [0, 0], [20, 10], [60, 10]];
      const base = { ground, bottom: -30, face: { toe: [0, 0], crest: [20, 10] } };
      const wet = prepare({ ...base, layers: [{ mat: { name: "s", gamma: 18, gsat: gs, c: 5, phi: 30 } }], piezo: [[-30, 15], [60, 15]], gw });
      const dry = prepare({ ...base, layers: [{ mat: { name: "s", gamma: gs - gw, gsat: gs - gw, c: 5, phi: 30 } }] });
      const user = { xc: 8, yc: 22, R: 25 };
      const gU = (x) => (x < 0 ? 0 : x < 20 ? x / 2 : 10);
      const xs = crossings(gU, user);
      const c = { xc: -user.xc, yc: user.yc, R: user.R };
      const at = (P) => factors(P, buildSlices(P, circleSlip(P, c, -xs[xs.length - 1], -xs[0], 60), { n: 60 }), c);
      const a = at(wet), b = at(dry);
      return {
        expected: b.janbu, rows: [["Janbu simplified (exact)", a.janbu]], tol: 1e-9,
        also: [
          { label: "Bishop simplified", value: a.bishop, expected: b.bishop, tol: 2e-3 },
          { label: "Spencer", value: valueOf(a, "spencer"), expected: valueOf(b, "spencer"), tol: 2e-3 },
          { label: "Morgenstern-Price", value: valueOf(a, "mp"), expected: valueOf(b, "mp"), tol: 2e-3 },
        ],
      };
    },
  },
  {
    id: "infinite-slope", group: "Closed form",
    title: "Dry sand slope: critical F tends to tan φ / tan β",
    source: "Infinite slope, c = 0: F = tan φ / tan β (the search must find the shallow surface)",
    run() {
      const phi = 32, cot = 2;
      const P = prepare({
        ground: [[0, 0], [20, 0], [60, 20], [80, 20]], bottom: -10,
        layers: [{ mat: { name: "sand", gamma: 18, gsat: 20, c: 0, phi } }],
        face: { toe: [20, 0], crest: [60, 20] },
      });
      const r = criticalCircle(P, { method: "mp", minDepth: 0.3 });
      return { expected: Math.tan(phi * D) * cot, rows: [["Morgenstern-Price (search)", r.F]], tol: 0.03, oneSided: true };
    },
  },
  {
    id: "acads-1a", group: "Published",
    title: "ACADS 1(a) simple slope (Giam & Donald 1989)",
    source: "c' = 3 kPa, φ' = 19.6°, γ = 20 kN/m³, 2:1 slope 10 m high. Referee F = 1.00; GeoStudio M-P 0.991; Slide Bishop 0.987, Spencer 0.986",
    run() {
      const P = prepare({
        ground: [[20, 25], [30, 25], [50, 35], [70, 35]], bottom: 20,
        layers: [{ mat: { name: "soil", gamma: 20, gsat: 20, c: 3, phi: 19.6 } }],
        face: { toe: [30, 25], crest: [50, 35] },
      });
      const r = criticalCircle(P, { method: "mp" });
      return { expected: 0.991, rows: [["Morgenstern-Price", valueOf(r.results, "mp")], ["Spencer", valueOf(r.results, "spencer")], ["Bishop simplified", r.results.bishop]], tol: 0.012 };
    },
  },
  {
    id: "hudson", group: "Armour",
    title: "Hudson: rock armour mass by hand",
    source: "M50 = ρr Hs³ / (KD Δ³ cot α); Hs 2 m, cot α 2, KD 4, ρr 2650, ρw 1025",
    run() {
      const a = rockArmour({ Hs: 2, Tp: 8, h: 10, cot: 2, rhoR: 2650, rhoW: 1025, P: 0.4, S: 2, N: 3000, governing: "hudson" });
      const Dl = 2650 / 1025 - 1;
      return { expected: 2650 * 8 / (4 * Dl ** 3 * 2), rows: [["Talus M50 (kg)", a.hudson.M50]], tol: 1e-9 };
    },
  },
  {
    id: "vdm", group: "Armour",
    title: "Van der Meer (1988) deep water, plunging and surging",
    source: "Hs/(ΔDn50) = 6.2 P^0.18 (S/√N)^0.2 ξm^-0.5 (plunging), 1.0 P^-0.13 (S/√N)^0.2 √cot α ξm^P (surging)",
    run() {
      const w = { Hs: 2, Tp: 8, cot: 2 };
      const { xim, tana } = waveParams(w);
      const P = 0.4, S = 2, N = 3000;
      const pl = 6.2 * P ** 0.18 * (S / Math.sqrt(N)) ** 0.2 * xim ** -0.5;
      const su = 1.0 * P ** -0.13 * (S / Math.sqrt(N)) ** 0.2 * Math.sqrt(2) * xim ** P;
      const xicr = (6.2 * P ** 0.31 * Math.sqrt(tana)) ** (1 / (P + 0.5));
      const r = vanDerMeerNs(w, P, S, N, false);
      return { expected: xim < xicr ? pl : su, rows: [["Talus Ns", r.Ns]], tol: 1e-12 };
    },
  },
  {
    id: "accropode", group: "Armour",
    title: "Accropode: design stability number 2.7 (CLI)",
    source: "Ns = (KD cot α)^(1/3) with KD = 15 at 4:3 gives 2.71; CLI design value Ns = 2.7",
    run() {
      const a = accropode({ Hs: 4, Tp: 10, h: 12, cot: 4 / 3, rhoC: 2400, rhoW: 1025, unit: "accropode1" });
      return { expected: 2.7, rows: [["Talus Ns", a.Ns]], tol: 0.01 };
    },
  },
  {
    id: "plane-joint", group: "Limit equilibrium",
    title: "Plane failure along a joint set (Hoek and Bray)",
    source: "20 m face at 60°, joints dipping 35° out of it with c' 20 kPa and φ' 30°, γ 25 kN/m³, dry: F = (c A + W cos ψp tan φ) / (W sin ψp) with A = H / sin ψp and W = ½ γ H² (cot ψp − cot ψf) = 1.1104; the rock between the joints is strong (c' 300 kPa, φ' 45°)",
    run() {
      const D = Math.PI / 180, H = 20, pf = 60, pp = 35, g = 25, c = 20, phi = 30, xc = 20 + H / Math.tan(pf * D);
      const P = prepare({ ground: [[0, 0], [20, 0], [xc, H], [90, H]], bottom: -15, face: { toe: [20, 0], crest: [xc, H] },
        layers: [{ top: null, mat: { name: "Rock", gamma: g, gsat: g, kind: "drained", c: 300, phi: 45, joint: { dip: pp, c, phi, range: 1 } } }] });
      const j = jointSearch(P, pp, { method: "spencer", slices: 40 });
      const A = H / Math.sin(pp * D), W = 0.5 * g * H * H * (1 / Math.tan(pp * D) - 1 / Math.tan(pf * D));
      const F = (c * A + W * Math.cos(pp * D) * Math.tan(phi * D)) / (W * Math.sin(pp * D));
      return { expected: F, rows: [["Talus Spencer", valueOf(j.results, "spencer")], ["Talus Morgenstern-Price", valueOf(j.results, "mp")], ["Talus Janbu simplified", valueOf(j.results, "janbu")]], tol: 1e-6 };
    },
  },
  {
    id: "plane-anchor", group: "Limit equilibrium",
    title: "Plane failure held by a horizontal anchor, active and passive",
    source: "The joint plane above (35°, c' 20 kPa, φ' 30°) with a 500 kN/m horizontal anchor. Active: F = (cA + (W cos ψ + T sin ψ) tan φ) / (W sin ψ − T cos ψ). Passive (T / F, as SLOPE/W's F-of-S-dependent reinforcement): W sin ψ F² − (cA + W cos ψ tan φ + T cos ψ) F − T sin ψ tan φ = 0",
    run() {
      const D = Math.PI / 180, H = 20, pf = 60, pp = 35, g = 25, c = 20, phi = 30, T = 500, xc = 20 + H / Math.tan(pf * D);
      const model = (passive) => ({ ground: [[0, 0], [20, 0], [xc, H], [90, H]], bottom: -15, face: { toe: [20, 0], crest: [xc, H] }, passive,
        reinforcement: [{ kind: "anchor", x: 20 + 10 / Math.tan(pf * D), y: 10, angle: 0, length: 60, bond: 0.5, T }],
        layers: [{ top: null, mat: { name: "Rock", gamma: g, gsat: g, kind: "drained", c: 300, phi: 45, joint: { dip: pp, c, phi, range: 1 } } }] });
      const A = H / Math.sin(pp * D), W = 0.5 * g * H * H * (1 / Math.tan(pp * D) - 1 / Math.tan(pf * D));
      const sp = Math.sin(pp * D), cp = Math.cos(pp * D), tp = Math.tan(phi * D);
      const act = (c * A + (W * cp + T * sp) * tp) / (W * sp - T * cp);
      const a2 = W * sp, b2 = c * A + W * cp * tp + T * cp, c2 = T * sp * tp, pas = (b2 + Math.sqrt(b2 * b2 + 4 * a2 * c2)) / (2 * a2);
      const ja = jointSearch(prepare(model(false)), pp, { method: "spencer", slices: 40 }), jp = jointSearch(prepare(model(true)), pp, { method: "spencer", slices: 40 });
      return { expected: act, rows: [["Talus Spencer, active", valueOf(ja.results, "spencer")]], tol: 1e-6,
        also: [{ label: "Talus Spencer, passive", value: valueOf(jp.results, "spencer"), expected: pas, tol: 1e-6 }] };
    },
  },
  {
    id: "wedge", group: "Rock wedge",
    title: "Wedge on two joints: Hoek and Bray's worked geometry, friction only",
    source: "Joints 45°/105° (φ 20°) and 70°/235° (φ 30°), face 65°/185°, upper surface 12°/195°, dry: line of intersection 31.2° towards 157.7° (Hoek and Bray 1981), and F = A tan φ1 + B tan φ2 from their chart equations",
    run() {
      const j1 = { dip: 45, dir: 105, c: 0, phi: 20 }, j2 = { dip: 70, dir: 235, c: 0, phi: 30 };
      const w = wedge({ j1, j2, face: { dip: 65, dir: 185 }, top: { dip: 12, dir: 195 }, H: 30, gamma: 25 });
      return { expected: wedgeChart(j1, j2).F, rows: [["Talus wedge, vector solution", w.F]], tol: 1e-9,
        also: [{ label: "Plunge of the line of intersection, °", value: w.plunge, expected: 31.2, tol: 0.002 },
          { label: "Trend of the line of intersection, °", value: w.trend, expected: 157.7, tol: 0.0005 }] };
    },
  },
  {
    id: "wedge-sym", group: "Rock wedge",
    title: "Symmetric wedge: the wedge factor",
    source: "Two joints dipping 60° at 150° and 210°: F = K tan φ / tan ψi with K = sin β / sin(ξ / 2) (Hoek and Bray 1981), β the tilt of the wedge's bisector and ξ the angle between the joints, measured normal to the line of intersection",
    run() {
      const D = Math.PI / 180;
      const j1 = { dip: 60, dir: 150, c: 0, phi: 30 }, j2 = { dip: 60, dir: 210, c: 0, phi: 30 };
      const w = wedge({ j1, j2, face: { dip: 75, dir: 180 }, top: { dip: 0, dir: 180 }, H: 20 });
      // in the plane normal to the line (plunge psi towards 180°): each joint's trace, from the
      // normals' angle; beta = 90° for a symmetric pair, xi = 180° − angle between the normals
      const n = (d, a) => [Math.sin(d * D) * Math.sin(a * D), Math.sin(d * D) * Math.cos(a * D), Math.cos(d * D)];
      const a = n(60, 150), b = n(60, 210), cosT = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const xi = Math.PI - Math.acos(cosT), K = 1 / Math.sin(xi / 2);
      const psi = Math.atan(Math.tan(60 * D) * Math.cos(30 * D));
      return { expected: K * Math.tan(30 * D) / Math.tan(psi), rows: [["Talus wedge", w.F]], tol: 1e-9 };
    },
  },
  {
    id: "barton", group: "Limit equilibrium",
    title: "Barton-Bandis joints: an infinite rock slab",
    source: "A slab 3 m thick and 400 m long on a joint dipping 35°, γ 25, dry, JRC 8, JCS 40 MPa, φr 28°: σn = γ z cos ψ (z normal to the joint), F = tan(φr + JRC log10(JCS/σn)) / tan ψ (Barton and Choubey 1977)",
    run() {
      const D = Math.PI / 180, z = 3, psi = 35, L = 400, t = Math.tan(psi * D), sec = 1 / Math.cos(psi * D);
      // a long slab: ground parallel to the joint, from a vertical back scarp to a vertical toe step
      const g = [[0, L * t + z * sec], [L, z * sec], [L + 0.001, 0], [L + 50, 0]];
      const model = { ground: g, bottom: -20, face: { toe: [L + 0.001, 0], crest: [0, L * t + z * sec] },
        layers: [{ top: null, mat: { name: "Rock", gamma: 25, gsat: 25, kind: "drained", c: 0, phi: 0, joint: { dip: psi, c: 0, phi: 28, range: 1, jrc: 8, jcs: 40 } } }] };
      const P = prepare(model), j = (x) => (L - x) * t;
      // the crest is already on the left: from a scarp at x = 5 down the joint to the toe step
      const slip = [[5, yAt(P.ground, 5)], [5.01, j(5.01)], [L, 0], [L + 0.001, 0]];
      const cut = buildSlices(P, slip, { n: 80, exact: true });
      const r = refineHB(P, cut, null, "spencer");
      const sn = 25 * z * Math.cos(psi * D);   // z measured normal to the joint
      return { expected: Math.tan((28 + 8 * Math.log10(40000 / sn)) * D) / t, rows: [["Talus Spencer (slab)", r.F]], tol: 1e-3 };
    },
  },
  {
    id: "cubes-nod0", group: "Armour",
    title: "Cubes and Tetrapods: Van der Meer (1988) at no damage",
    source: "Nod = 0: Hs/ΔDn = 1.0 som^-0.1 for cubes and 0.85 som^-0.2 for Tetrapods (Van der Meer 1999, Eqs 15-16)",
    run() {
      const w = { Hs: 3, Tp: 9.6, h: 15, cot: 1.5, rhoC: 2400, rhoW: 1025, N: 3000, Nod: 0, governing: "vdm" };
      const som = waveParams(w).som;
      const c = concreteUnit({ ...w, unit: "cube" }), t = concreteUnit({ ...w, unit: "tetrapod" });
      return { expected: som ** -0.1, rows: [["Talus Ns, cubes", c.Ns]], tol: 1e-12, also: [{ label: "Talus Ns, Tetrapods", value: t.Ns, expected: 0.85 * som ** -0.2, tol: 1e-12 }] };
    },
  },
  {
    id: "shoaling", group: "Armour",
    title: "Wave shoaling coefficient (linear theory)",
    source: "Ks = [2 n tanh kh]^-1/2 with the dispersion relation solved by direct iteration (independent of Talus's Newton solution)",
    run() {
      const exact = (T, h) => {
        let L = 9.81 * T * T / (2 * Math.PI);
        for (let i = 0; i < 200; i++) L = 9.81 * T * T / (2 * Math.PI) * Math.tanh(2 * Math.PI * h / L);
        const k = 2 * Math.PI / L, n = 0.5 * (1 + 2 * k * h / Math.sinh(2 * k * h));
        return 1 / Math.sqrt(2 * n * Math.tanh(k * h));
      };
      return { expected: exact(10, 6), rows: [["Talus Ks, T 10 s, h 6 m", shoaling(10, 6).Ks]], tol: 1e-6, also: [{ label: "Talus Ks, T 8 s, h 20 m", value: shoaling(8, 20).Ks, expected: exact(8, 20), tol: 1e-6 }] };
    },
  },
  {
    id: "toe", group: "Armour",
    title: "Toe rock (Van der Meer 1998)",
    source: "Hs/(ΔDn50) = (2 + 6.2 (ht/h)^2.7) Nod^0.15, ht/h = 0.7, Nod = 0.5",
    run() {
      const t = toe({ Hs: 2, h: 10, ht: 7, rhoR: 2650, rhoW: 1025, Nod: 0.5 });
      return { expected: (2 + 6.2 * 0.7 ** 2.7) * 0.5 ** 0.15, rows: [["Talus Ns", t.Ns]], tol: 1e-12 };
    },
  },
  {
    id: "seep-confined", group: "Seepage",
    title: "Confined flow through a block: linear head, Darcy discharge",
    source: "20 m long, 5 m thick, k = 1e-5 m/s, heads 10 m and 6 m: q = k A Δh / L = 1.0e-5 m³/s per m, h(7 m) = 8.6 m",
    run() {
      const r = seepage({ ground: [[0, 5], [20, 5]], bottom: 0, layers: [{ top: [[0, 5], [20, 5]], k: 1e-5 }], left: 10, right: 6 }, { nx: 20, ny: 5, confined: true });
      return { expected: 1e-5, rows: [["Talus q (m³/s per m)", r.q]], tol: 1e-9, also: [{ label: "Talus h at x = 7 m", value: r.head(7, 2.3), expected: 8.6, tol: 1e-9 }] };
    },
  },
  {
    id: "seep-dam", group: "Seepage",
    title: "Unconfined flow through a rectangular dam (Dupuit–Charny)",
    source: "Charny (1951): q = k (h1² − h2²) / 2L is exact for the discharge; L = 20 m, h1 = 8 m, h2 = 2 m, k = 1e-5 m/s gives 1.5e-5 m³/s per m",
    run() {
      const k = 1e-5, L = 20, h1 = 8, h2 = 2;
      const dam = (nx, ny, H) => seepage({ ground: [[0, H], [L, H]], bottom: 0, layers: [{ top: [[0, H], [L, H]], k }], left: h1, right: h2 }, { nx, ny }).q;
      const r2 = seepage({ ground: [[0, 12], [30, 12]], bottom: 0, layers: [{ top: [[0, 12], [30, 12]], k }], left: 10, right: 3 }, { nx: 60, ny: 30 }).q;
      return { expected: k * (h1 * h1 - h2 * h2) / (2 * L), rows: [["Talus q, 40 × 30 mesh", dam(40, 30, 12)]], tol: 0.02,
        also: [{ label: "L = 30 m, h1 = 10 m, h2 = 3 m", value: r2, expected: k * (100 - 9) / 60, tol: 0.02 }] };
    },
  },
  {
    id: "drawdown-envelopes", group: "Drawdown",
    title: "Three-stage drawdown strengths at Kc = 1, Kc = Kf and between (Duncan, Wright and Wong 1990)",
    source: "Kc = 1: the Mohr circle with σ3 = σ'fc tangent to the R envelope, found here numerically; Kc = Kf: c' + σ'fc tan φ'; between: linear in Kc. c' 10, φ' 30°, cR 20, φR 15°, σ'fc 100 kPa",
    run() {
      const env = { c: 10, phi: 30, cR: 20, phiR: 15 }, s = 100;
      // Kc = 1 by bisection on the circle's radius: tangent when its distance to the R line equals r
      const tr = Math.tan(15 * D);
      let lo = 0, hi = 1e4;
      for (let k = 0; k < 200; k++) { const r = (lo + hi) / 2, p = s + r; const dist = (20 + p * tr) * Math.cos(15 * D); if (dist > r) lo = r; else hi = r; }
      const r = (lo + hi) / 2, t1 = r * Math.cos(15 * D);
      const iso = stagedStrength(s, 0, env);
      const tKf = 10 + s * Math.tan(30 * D);
      const onEnv = stagedStrength(s, tKf * 0.999999999, env);
      // halfway in Kc
      const Kf = iso.Kf, Kmid = (1 + Kf) / 2;
      const sp = Math.sin(30 * D), cp = Math.cos(30 * D);
      // the shear on the failure plane that gives Kc = Kmid at σ'fc = s
      const t = s * (Kmid - 1) / ((1 + sp) / cp + Kmid * (1 - sp) / cp);
      const mid = stagedStrength(s, t, env);
      return { expected: t1, rows: [["Talus τff at Kc = 1 (kPa)", iso.tau]], tol: 1e-9,
        also: [{ label: "Talus τff at Kc = Kf (kPa)", value: onEnv.tau, expected: tKf, tol: 1e-6 },
          { label: "Talus τff halfway in Kc (kPa)", value: mid.tau, expected: (t1 + tKf) / 2, tol: 1e-9 }] };
    },
  },
  {
    id: "fem-undrained", group: "Finite elements",
    title: "Strength reduction: undrained 2:1 slope on a foundation, Griffiths and Lane (1999) example 3",
    source: "H 10 m, su/γH = 0.25, foundation 10 m deep (D = 2); Griffiths and Lane find F = 1.45 by finite elements (Taylor's chart 1.47)",
    run() {
      const model = { ground: [[-30, 0], [0, 0], [20, 10], [45, 10]], bottom: -10, layers: [{ mat: { name: "clay", gamma: 20, gsat: 20, su: 50, kind: "undrained" } }], face: { toe: [0, 0], crest: [20, 10] } };
      const r = strengthReduction(model, { nx: 20, ny: 8, guess: 1.45, precision: 0.01 });
      return { expected: 1.45, rows: [["Talus F (finite elements, 20 × 8 quads)", r.F]], tol: 0.02 };
    },
  },
  {
    id: "fem-drained", group: "Finite elements",
    title: "Strength reduction: c'-φ' 2:1 slope, Griffiths and Lane (1999) example 1",
    source: "H 10 m, c'/γH = 0.05, φ' 20°, no foundation (D = 1); Bishop and Morgenstern's charts give 1.38, Griffiths and Lane's finite elements about 1.4",
    run() {
      const model = { ground: [[0, 0], [20, 10], [35, 10]], bottom: 0, layers: [{ mat: { name: "soil", gamma: 20, gsat: 20, c: 10, phi: 20, kind: "drained" } }], face: { toe: [0, 0], crest: [20, 10] } };
      const r = strengthReduction(model, { nx: 20, ny: 8, guess: 1.4, precision: 0.01 });
      return { expected: 1.38, rows: [["Talus F (finite elements, 20 × 8 quads)", r.F]], tol: 0.05 };
    },
  },
  {
    id: "newmark", group: "Seismic",
    title: "Newmark displacement, Jibson (2007)",
    source: "log D = 0.215 + log[(1 − ky/amax)^2.341 (ky/amax)^−1.438]; ky/amax = 0.5 gives D = 0.877 cm",
    run() {
      return { expected: Math.pow(10, 0.215 + Math.log10(0.5 ** 2.341 * 0.5 ** -1.438)), rows: [["Talus D (cm)", newmark(0.1, 0.2).D]], tol: 1e-12 };
    },
  },
];

/** Runs one check: [{ label, value, expected, error, pass }]. */
export function runCheck(check) {
  const r = check.run();
  const rows = r.rows.map(([label, value]) => {
    const err = (value - r.expected) / r.expected;
    const pass = r.oneSided ? err >= -1e-9 && err <= r.tol : Math.abs(err) <= r.tol;
    return { label, value, expected: r.expected, error: err, tol: r.tol, pass };
  });
  for (const a of r.also || []) {
    const err = (a.value - a.expected) / a.expected;
    rows.push({ label: a.label, value: a.value, expected: a.expected, error: err, tol: a.tol, pass: Math.abs(err) <= a.tol });
  }
  return rows;
}
