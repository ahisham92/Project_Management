// Anchors on the seabed for chains and elastic lines.
//
//   block   concrete dead-weight block: holds by its submerged weight (uplift) and friction (sliding)
//   screw   helical (screw) anchor, individual bearing method: each helix bears on the ground above it,
//           sand  Qh = Ah σ'v Nq,  Nq = e^(π tan φ') tan²(45° + φ'/2)   (Vesic; Perko 2009 Ch 5)
//           clay  Qh = Ah 9 su                                            (Perko 2009 Ch 5)
//           helices at least 5 Dh deep (deep failure) and 3 Dh apart; design Rd = φg ΣQh (AS 2159 Cl 4.3)
//   drag    drag-embedment anchor: holding = efficiency × weight in air, FOS 1.5; horizontal pull only
//
// kN, m.

import * as C from "./codes.js";
import { G } from "./hydro.js";
import { profile } from "./geotech.js";
import { check, fx } from "./check.js";

const nq = (phi) => Math.exp(Math.PI * Math.tan((phi * Math.PI) / 180)) * Math.tan(Math.PI / 4 + (phi * Math.PI) / 360) ** 2;

/** Ground stress and layer at depth z below the seabed (no scour at the anchors). */
function groundAt(prof, z) {
  const l = prof.layers.find((x) => z < x.z1) || prof.layers.at(-1);
  return { l, sv: l.sv0 + l.g * (z - l.z0) };
}

/** Ultimate tension of a helical anchor with helices Dh (m), count n, top helix at depth z1 (m). */
export function screwCapacity(prof, Dh, count, z1) {
  const Ah = (Math.PI * Dh * Dh) / 4, rows = [];
  for (let i = 0; i < count; i++) {
    const z = z1 + i * 3 * Dh, g = groundAt(prof, z);
    if (g.l.type === "rock") return { Qu: 0, rows, rock: true };
    const q = g.l.type === "clay" ? Ah * 9 * g.l.su : Ah * g.sv * nq(g.l.phi);
    rows.push({ z, type: g.l.type, sv: g.sv, q, Nq: g.l.type === "sand" ? nq(g.l.phi) : null, su: g.l.su });
  }
  return { Qu: rows.reduce((t, r) => t + r.q, 0), rows, rock: false };
}

/**
 * Anchor for a pull T (kN) with horizontal H and upward V components, at the seabed.
 * kind: "block" | "screw" | "drag". Returns { checks, kind, ... } for drawings and quantities.
 */
export function anchorDesign(p, kind, { T, H, V }, gw, { group = "Moorings", life = 25 } = {}) {
  const prof = profile(p.piles.soil, 0), top = prof.layers[0];
  const checks = [];
  if (kind === "drag" && V > 0.05 * T) kind = "block"; // a drag anchor needs the line to lie on the bed
  if ((kind === "screw" || kind === "drag") && top.type === "rock") {
    checks.push(check(group, `${kind === "screw" ? "Screw" : "Drag"} anchor in the ground`, 0, 1, { sense: "min", src: kind === "screw" ? C.SCREW.src : C.DRAG.src, working: ["Rock at the seabed: these anchors cannot be installed. Use concrete blocks or rock bolts."] }));
    return { kind, checks, failed: true };
  }
  if (kind === "screw") {
    const phiG = C.phiGb(+p.piles.arr || 2.5, p.piles.redundancy === "high");
    let pick = null;
    outer: for (const Dh of C.SCREW.helix) for (let count = 1; count <= 3; count++) {
      for (let z1 = Math.max(5 * Dh, C.SCREW.minDepth); z1 <= C.SCREW.maxDepth + 1e-9; z1 += 0.5) {
        const cap = screwCapacity(prof, Dh, count, z1);
        if (cap.rock) break;
        const r = { Dh, count, z1, ...cap, Rd: phiG * cap.Qu };
        if (!pick || r.Rd > pick.Rd) pick = r;
        if (r.Rd >= T) { pick = r; break outer; }
      }
    }
    // shaft: galvanised CHS in tension after the soil corrosion allowance
    const lifeKey = [5, 25, 50, 75, 100].find((y) => life <= y) || 100, loss = C.CORROSION.soil[lifeKey] + 0.5;
    const shaft = C.SCREW.shafts.map(([d, t]) => { const ti = t - loss, A = (Math.PI / 4) * (d * d - (d - 2 * ti) ** 2); return { d, t, ti, phiNt: (0.9 * 350 * A) / 1e3 }; }).find((s) => s.phiNt >= T) || null;
    const sh = shaft || C.SCREW.shafts.map(([d, t]) => ({ d, t, ti: t - loss, phiNt: (0.9 * 350 * (Math.PI / 4) * (d * d - (d - 2 * (t - loss)) ** 2)) / 1e3 })).at(-1);
    checks.push(check(group, "Screw anchor holding (individual bearing)", T, pick ? pick.Rd : 0, {
      unit: "kN", src: C.SCREW.src,
      working: [
        `Design pull T* = ${fx(T, 2)} kN in line with the anchor (H ${fx(H, 2)} kN, V ${fx(V, 2)} kN): the shaft is installed along the line of pull`,
        ...(pick ? pick.rows.map((r, i) => `Helix ${i + 1}: Ø${fx(pick.Dh * 1000, 0)} mm at ${fx(r.z, 2)} m in ${r.type}: ${r.type === "sand" ? `Ah σ'v Nq = ${fx((Math.PI * pick.Dh ** 2) / 4, 4)} × ${fx(r.sv, 1)} × ${fx(r.Nq, 1)}` : `Ah 9 su = ${fx((Math.PI * pick.Dh ** 2) / 4, 4)} × 9 × ${fx(r.su, 0)}`} = ${fx(r.q, 1)} kN`) : ["No helix arrangement works in this ground."]),
        pick ? `Qu = ${fx(pick.Qu, 1)} kN; φg = ${fx(phiG, 2)} (ARR ${p.piles.arr}) → Rd = ${fx(pick.Rd, 1)} kN; helices ≥ 5 Dh deep and 3 Dh apart` : "",
      ].filter(Boolean),
    }));
    checks.push(check(group, "Screw anchor shaft in tension", T, sh.phiNt, {
      unit: "kN", src: "AS 4100 Cl 7.2 (galvanised C350 CHS shaft, soil corrosion per EN 1993-5 Table 4-1 + 0.5 mm)",
      working: [`CHS ${sh.d} × ${sh.t}, ${fx(sh.ti, 2)} mm wall after ${fx(loss, 2)} mm loss: φNt = 0.9 fy A = ${fx(sh.phiNt, 1)} kN`],
    }));
    return { kind, checks, screw: pick, shaft: sh, phiG, side: pick ? pick.Dh : 0.4 };
  }
  if (kind === "drag") {
    const eff = C.DRAG.efficiency[top.type] || C.DRAG.efficiency.clay;
    const need = (C.DRAG.fos * H) / (eff * G / 1000);   // kg in air
    const mass = C.DRAG.sizes.find((m) => m >= need) || C.DRAG.sizes.at(-1);
    checks.push(check(group, "Drag anchor holding", H, (eff * mass * G) / 1000 / C.DRAG.fos, {
      unit: "kN", src: C.DRAG.src,
      working: [`Horizontal pull at the anchor H* = ${fx(H, 2)} kN (the chain lies on the bed)`, `High-holding-power anchor in ${top.type}: holding ≈ ${eff} × its weight; needed ${fx(need, 0)} kg → ${mass} kg anchor holds ${fx((eff * mass * G) / 1000, 1)} kN, / FOS ${C.DRAG.fos} = ${fx((eff * mass * G) / 1000 / C.DRAG.fos, 1)} kN`, "Proof-tension each anchor after setting it; it drags until it buries."],
    }));
    return { kind, checks, mass, side: Math.cbrt(mass / 7850) * 3 };
  }
  // concrete block: uplift by its submerged weight, sliding by friction on what is left
  const mu = C.ANCHOR.mu[top.type] ?? C.ANCHOR.mu.sand, fos = C.ANCHOR.fos;
  const Wsub = Math.max(fos * V, (fos * H) / mu + V);
  const side = Math.ceil(Math.cbrt(Wsub / (C.ANCHOR.gammaC - gw)) * 10) / 10;
  const W = side ** 3 * (C.ANCHOR.gammaC - gw);
  checks.push(check(group, "Anchor block sliding", H, (mu * (W - V)) / fos, {
    unit: "kN", src: C.ANCHOR.src,
    working: [`Pull at the anchor: H ${fx(H, 2)} kN, uplift ${fx(V, 2)} kN`, `Submerged weight needed W' = max(FOS·V, FOS·H/μ + V) = max(${fx(fos * V, 1)}, ${fx((fos * H) / mu + V, 1)}) = ${fx(Wsub, 1)} kN (μ ${mu} on ${top.type})`, `Concrete block ${fx(side, 1)} m cube: W' = ${fx(W, 1)} kN (${fx((side ** 3 * C.ANCHOR.gammaC) / G, 1)} t in air) → μ(W' − V)/FOS = ${fx((mu * (W - V)) / fos, 1)} kN`],
  }));
  if (V > 0) checks.push(check(group, "Anchor block uplift", V, W / fos, { unit: "kN", src: C.ANCHOR.src, working: [`W'/FOS = ${fx(W, 1)} / ${fos} = ${fx(W / fos, 1)} kN ≥ V* ${fx(V, 2)} kN`] }));
  return { kind: "block", checks, side, Wsub: W, mu };
}
