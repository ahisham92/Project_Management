// Pontoon — the drawings: the cross-section heeled under the stability load, and the
// governing pile with its levels, bending moment and deflection. Plain SVG, so the
// same drawings go into the printed Report.
import { immersed } from "../engine/hydro.js";

export const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f = (v, d = 2) => (Number.isFinite(v) ? (+v.toFixed(d)).toString() : "–");

/** Heeled section: the element chosen (walkway or finger) under the AS 3962 stability load. */
export function heelSVG(r, which = "walkway", { width = 900, height = 480 } = {}) {
  const fl = r.floats[which], sec = fl.sec, eq = fl.stability;
  if (!eq) return `<svg class="section" viewBox="0 0 ${width} ${height}"><text x="20" y="40">No equilibrium.</text></svg>`;
  const th = eq.theta, c = Math.cos(th), s = -Math.sin(th);
  const rot = ([y, z]) => [y * c - z * s, y * s + z * c];
  const B = sec.B, D = sec.deck;
  const span = Math.max(B, D) * 1.9, sc = Math.min(width, height * 1.6) / span;
  const cx = width / 2, cy = height * 0.55;
  const P = ([y, z]) => [cx + y * sc, cy - (z - eq.h) * sc];
  const poly = (pts, attrs) => `<polygon points="${pts.map((p) => P(rot(p)).map((v) => v.toFixed(1)).join(",")).join(" ")}" ${attrs}/>`;
  let out = `<svg class="section" viewBox="0 0 ${width} ${height}" role="img" aria-label="Heeled cross-section">`;
  out += `<rect x="0" y="${cy}" width="${width}" height="${height - cy}" fill="rgba(42,120,214,.18)"/><line x1="0" x2="${width}" y1="${cy}" y2="${cy}" stroke="#2a78d6" stroke-width="2"/>`;
  // deck/frame outline then the flotation
  out += poly([[-B / 2, sec.top], [B / 2, sec.top], [B / 2, D], [-B / 2, D]], `fill="var(--grid)" stroke="var(--ink-2)" stroke-width="1"`);
  for (const q of sec.rects) out += poly([[q.y0, q.z0], [q.y1, q.z0], [q.y1, q.z1], [q.y0, q.z1]], `fill="${r.project.type === "framed" ? "#3b3f45" : r.project.type === "modular" ? "#2a78d6" : "#c9c6bd"}" stroke="var(--ink)" stroke-width="1.2"`);
  // stability load on half the width
  const q0 = rot([0, D]), q1 = rot([B / 2, D]);
  for (let i = 0; i <= 6; i++) {
    const t = i / 6, y = q0[0] + t * (q1[0] - q0[0]), z = q0[1] + t * (q1[1] - q0[1]);
    const [X, Y] = P([y, z]);
    out += `<line x1="${X}" y1="${Y - 34}" x2="${X}" y2="${Y - 4}" stroke="#e34948" stroke-width="2"/><path d="M${X - 4} ${Y - 9} L${X} ${Y - 2} L${X + 4} ${Y - 9}" fill="#e34948"/>`;
  }
  // G and B
  const W = sec.w + (r.project.access === "restricted" ? 1.5 : 2.0) * B / 2;
  const ws = W - sec.w, yg = (ws * B / 4) / W, zg = (sec.w * sec.zg + ws * D) / W;
  const G = P(rot([yg, zg]));
  const im = immersed(sec.rects, th, eq.h);
  const Bp = [cx + im.y * sc, cy - (im.z - eq.h) * sc];
  out += `<circle cx="${G[0]}" cy="${G[1]}" r="5" fill="var(--ink)"/><text x="${G[0] + 8}" y="${G[1] - 6}" class="lbl">G</text>`;
  out += `<circle cx="${Bp[0]}" cy="${Bp[1]}" r="5" fill="#2a78d6"/><text x="${Bp[0] + 8}" y="${Bp[1] + 14}" class="lbl">B</text>`;
  out += `<line x1="${G[0]}" y1="${G[1]}" x2="${G[0]}" y2="${cy + 60}" stroke="var(--ink)" stroke-dasharray="4 3"/><line x1="${Bp[0]}" y1="${Bp[1]}" x2="${Bp[0]}" y2="${Bp[1] - 140}" stroke="#2a78d6" stroke-dasharray="4 3"/>`;
  const deg = (th * 180) / Math.PI;
  out += `<text x="${width - 16}" y="${height - 34}" text-anchor="end" class="lbl">${esc(fl.name)} · ${f(B, 2)} m wide · stability load ${r.project.access === "restricted" ? "1.5" : "2.0"} kPa on half the width</text>`;
  out += `<text x="${width - 16}" y="${height - 14}" text-anchor="end" class="lbl">Heel ${f(deg, 2)}° · flotation top on the low side ${f((fl.checks.find((c) => c.name.startsWith("Freeboard to flotation, stability"))?.value ?? NaN) * 1000, 0)} mm above water</text>`;
  out += `</svg>`;
  return out;
}

/** The governing pile: levels, bending moment and deflection down its length. */
export function pileSVG(r, { width = 900, height = 520 } = {}) {
  const P = r.piles, g = P.gov, resp = g.resp;
  const top = P.pileTop, toe = P.toe, ground = P.ground, head = ground + g.e;
  const zOf = (x) => head - x; // x measured down from the guide
  const zmin = toe - 0.5, zmax = top + 0.5;
  const H = height - 150, Y = (z) => 100 + ((zmax - z) / (zmax - zmin)) * H;
  const px = 150;
  let out = `<svg class="section" viewBox="0 0 ${width} ${height}" role="img" aria-label="Pile diagram">`;
  // water and bed
  out += `<rect x="40" y="${Y(g.level)}" width="${width - 80}" height="${Y(ground) - Y(g.level)}" fill="rgba(42,120,214,.16)"/>`;
  out += `<rect x="40" y="${Y(ground)}" width="${width - 80}" height="${Y(zmin) - Y(ground)}" fill="rgba(205,185,143,.35)"/>`;
  const lvl = (z, t, col = "var(--ink-2)", right = false) => `<line x1="40" x2="${width - 40}" y1="${Y(z)}" y2="${Y(z)}" stroke="${col}" stroke-dasharray="5 4"/><text x="${right ? width - 44 : 44}" y="${Y(z) + (right ? 13 : -4)}"${right ? ' text-anchor="end"' : ""} class="lbl sm">${esc(t)} ${f(z, 2)}</text>`;
  out += lvl(top, "Pile top") + lvl(g.level, `Water (${g.combo.level})`, "#2a78d6") + lvl(+r.project.site.seabed, "Seabed") + (Math.abs(ground - +r.project.site.seabed) > 0.01 ? lvl(ground, "Scoured bed", "var(--ink-2)", true) : "") + lvl(toe, "Toe");
  const w = Math.max(6, P.ps.D * 18);
  out += `<rect x="${px - w / 2}" y="${Y(top)}" width="${w}" height="${Y(toe) - Y(top)}" fill="var(--axis)" stroke="var(--ink)"/>`;
  out += `<path d="M${px - 40} ${Y(head)} L${px - w / 2 - 2} ${Y(head)}" stroke="#e34948" stroke-width="3"/><path d="M${px - w / 2 - 10} ${Y(head) - 5} L${px - w / 2 - 2} ${Y(head)} L${px - w / 2 - 10} ${Y(head) + 5}" fill="#e34948"/><text x="${px - 120}" y="${Y(head) - 8}" class="lbl sm">H* ${f(g.H, 1)} kN</text>`;
  // moment and deflection plots
  const plot = (x0, wdt, vals, colour, label, unit, scale = 1) => {
    const m = Math.max(...vals.map((v) => Math.abs(v))) || 1;
    const pts = vals.map((v, i) => `${(x0 + wdt / 2 + (v / m) * (wdt / 2 - 10)).toFixed(1)},${Y(zOf(resp.x[i])).toFixed(1)}`);
    let s = `<line x1="${x0 + wdt / 2}" x2="${x0 + wdt / 2}" y1="${Y(head)}" y2="${Y(toe)}" stroke="var(--grid)"/>`;
    s += `<polyline points="${pts.join(" ")}" fill="none" stroke="${colour}" stroke-width="2.2"/>`;
    s += `<text x="${x0 + wdt / 2}" y="${height - 30}" text-anchor="middle" class="lbl">${esc(label)} · max ${f(m * scale, 1)} ${unit}</text>`;
    return s;
  };
  out += plot(260, 300, resp.M, "#eb6834", "Bending moment", "kN·m");
  out += plot(580, 280, resp.w.map((v) => v * 1000), "#1baf7a", "Deflection", "mm");
  out += `<text x="${width - 40}" y="${height - 10}" text-anchor="end" class="lbl sm">${esc(P.ps.desc)} · embedded ${f(P.Lreq, 1)} m · ${esc(g.combo.name)}</text>`;
  out += `</svg>`;
  return out;
}

/** Chain mooring in elevation: the governing catenary from the fairlead under the pontoon to the
 * touch-down point and along the bed to the anchor block, with the at-rest shape (a quarter of the pull) dashed. */
export function chainSVG(r, { width = 900, height = 420 } = {}) {
  const M = r.piles, g = M.gov, bed = +r.project.site.seabed;
  const T = r.floats.walkway.ini.T, deck = r.floats.walkway.sec.deck, B = r.layout.walkW;
  const zf = g.level - T, R = M.radius, side = M.block.side;
  const xmin = -B - 2, xmax = R + side + 2, zmin = bed - 1.6, zmax = g.level + deck + 1.5;
  const sx = (width - 100) / (xmax - xmin), sz = (height - 150) / (zmax - zmin);
  const X = (x) => 50 + (x - xmin) * sx, Y = (z) => 60 + (zmax - z) * sz;
  let out = `<svg class="section" viewBox="0 0 ${width} ${height}" role="img" aria-label="Chain mooring diagram">`;
  out += `<rect x="${X(xmin)}" y="${Y(g.level)}" width="${X(xmax) - X(xmin)}" height="${Y(bed) - Y(g.level)}" fill="rgba(42,120,214,.16)"/>`;
  out += `<rect x="${X(xmin)}" y="${Y(bed)}" width="${X(xmax) - X(xmin)}" height="${Y(zmin) - Y(bed)}" fill="rgba(205,185,143,.35)"/>`;
  const lvl = (z, t, col = "var(--ink-2)") => `<line x1="${X(xmin)}" x2="${X(xmax)}" y1="${Y(z)}" y2="${Y(z)}" stroke="${col}" stroke-dasharray="5 4"/><text x="${X(0) + 8}" y="${Y(z) - 4}" class="lbl sm">${esc(t)} ${f(z, 2)}</text>`;
  out += lvl(g.level, `Water (${g.combo.level})`, "#2a78d6") + lvl(bed, "Seabed");
  // pontoon
  out += `<rect x="${X(-B)}" y="${Y(zf + deck)}" width="${X(0) - X(-B)}" height="${Y(zf) - Y(zf + deck)}" fill="var(--axis)" stroke="var(--ink)"/>`;
  // a catenary from the fairlead (x = 0, z = zf) touching down at horizontal distance xs
  const curve = (H) => {
    const a = H / M.w, h = zf - bed, sl = Math.sqrt(h * h + (2 * h * H) / M.w), xs = a * Math.asinh(sl / a);
    const pts = [];
    for (let i = 0; i <= 40; i++) { const u = (i / 40) * xs; pts.push([xs - u, Math.min(zf, bed + a * (Math.cosh(u / a) - 1))]); }
    pts.reverse(); pts.push([R, bed]);
    return pts.map(([x, z]) => `${X(x).toFixed(1)},${Y(z).toFixed(1)}`).join(" ");
  };
  out += `<polyline points="${curve(Math.max(0.5, g.H / 4))}" fill="none" stroke="var(--ink-2)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
  out += `<polyline points="${curve(g.H)}" fill="none" stroke="#eb6834" stroke-width="2.4"/>`;
  // anchor block
  out += `<rect x="${X(R)}" y="${Y(bed + side)}" width="${X(R + side) - X(R)}" height="${Y(bed) - Y(bed + side)}" fill="var(--grid)" stroke="var(--ink)"/>`;
  out += `<text x="${X(R + side / 2)}" y="${Y(bed + side) - 6}" text-anchor="middle" class="lbl sm">Block ${f(side, 1)} m</text>`;
  out += `<path d="M${X(-B / 2)} ${Y(zf + deck) - 26} l40 0" stroke="#e34948" stroke-width="3"/><path d="M${X(-B / 2) + 40} ${Y(zf + deck) - 31} l8 5 l-8 5" fill="#e34948"/><text x="${X(-B / 2)}" y="${Y(zf + deck) - 34}" class="lbl sm">H ${f(g.H, 1)} kN per chain</text>`;
  out += `<text x="60" y="${Y(bed) + 18}" class="lbl">Studless chain ${f(M.d, 0)} mm (${f(M.dEnd, 1)} mm at end of life) · T ${f(g.T, 1)} kN · MBL ${f(M.mbl, 0)} kN · length ${f(M.chainLen, 1)} m</text>`;
  out += `<text x="60" y="${Y(bed) + 34}" class="lbl sm">Solid: governing pull (${esc(g.combo.name)}) · dashed: at rest, a quarter of the pull · vertical scale exaggerated</text>`;
  out += `</svg>`;
  return out;
}

/** Elastic lines or fixed arms in elevation, across the arm: the pontoon, the line or arm at each water level, and what it is fixed to. */
export function lineSVG(r, { width = 900, height = 420 } = {}) {
  const M = r.piles, bed = +r.project.site.seabed, lv = r.levels;
  const T = r.floats.walkway.ini.T, deck = r.floats.walkway.sec.deck, B = r.layout.walkW;
  const arms = M.type === "arms";
  const levels = [["LAT", lv.LAT], ["HAT", lv.HAT], ["MAX", lv.MAX]].filter(([, z]) => Number.isFinite(z));
  const reach = arms ? M.plan : M.radius;
  const xmin = arms ? -reach - 3 : -B - 2, xmax = arms ? B + 2 : reach + 2;
  const zmin = bed - (arms ? 0.8 : 1.2), zmax = Math.max(...levels.map(([, z]) => z)) + deck + (arms ? 2.6 : 1.5);
  const sx = (width - 100) / (xmax - xmin), sz = (height - 150) / (zmax - zmin);
  const X = (x) => 50 + (x - xmin) * sx, Y = (z) => 60 + (zmax - z) * sz;
  let out = `<svg class="section" viewBox="0 0 ${width} ${height}" role="img" aria-label="${arms ? "Mooring arm" : "Elastic mooring line"} diagram">`;
  const top = levels.at(-1)[1];
  out += `<rect x="${X(xmin)}" y="${Y(top)}" width="${X(xmax) - X(xmin)}" height="${Y(bed) - Y(top)}" fill="rgba(42,120,214,.12)"/>`;
  out += `<rect x="${X(xmin)}" y="${Y(bed)}" width="${X(xmax) - X(xmin)}" height="${Y(zmin) - Y(bed)}" fill="rgba(205,185,143,.35)"/>`;
  const lvl = (z, t, col = "var(--ink-2)") => `<line x1="${X(xmin)}" x2="${X(xmax)}" y1="${Y(z)}" y2="${Y(z)}" stroke="${col}" stroke-dasharray="5 4" opacity=".7"/><text x="${X(xmax) - 6}" y="${Y(z) - 4}" text-anchor="end" class="lbl sm">${esc(t)} ${f(z, 2)}</text>`;
  levels.forEach(([k, z]) => { out += lvl(z, k, "#2a78d6"); });
  out += lvl(bed, "Seabed");
  const pontoon = (z, op) => `<rect x="${X(arms ? 0 : -B)}" y="${Y(z - T + deck)}" width="${X(arms ? B : 0) - X(arms ? 0 : -B)}" height="${Y(z - T) - Y(z - T + deck)}" fill="var(--axis)" stroke="var(--ink)" opacity="${op}"/>`;
  if (arms) {
    // quay wall at x = −plan, hinge at M.hinge; the arm to the pontoon edge at each level
    const qx = -reach, qTop = Math.max(M.hinge + 1.0, top + 0.8);
    out += `<rect x="${X(qx - 2.5)}" y="${Y(qTop)}" width="${X(qx) - X(qx - 2.5)}" height="${Y(bed) - Y(qTop)}" fill="var(--grid)" stroke="var(--ink)"/>`;
    out += `<text x="${X(qx - 1.25)}" y="${Y(qTop) - 6}" text-anchor="middle" class="lbl sm">Quay wall</text>`;
    levels.forEach(([k, z], i) => {
      const za = z - T + deck - 0.25, op = i === 0 ? 1 : 0.45;
      out += pontoon(z, op);
      out += `<line x1="${X(qx)}" y1="${Y(M.hinge)}" x2="${X(0)}" y2="${Y(za)}" stroke="#eb6834" stroke-width="${i === 0 ? 3 : 2}" opacity="${op}"/>`;
      out += `<circle cx="${X(0)}" cy="${Y(za)}" r="4" fill="var(--ink)" opacity="${op}"/>`;
    });
    out += `<circle cx="${X(qx)}" cy="${Y(M.hinge)}" r="5" fill="var(--ink)"/>`;
    out += `<text x="60" y="${Y(bed) + 18}" class="lbl">Arms CHS ${f(M.d, 1)} × ${f(M.t, 1)}, ${f(M.La, 1)} m long, pinned at the quay (${f(M.hinge, 2)} m CD) and the pontoon · ${f((M.th * 180) / Math.PI, 1)}° at the extreme levels · N* ${f(M.gov?.N, 1)} kN</text>`;
    out += `<text x="60" y="${Y(bed) + 34}" class="lbl sm">Pontoon drawn at ${levels.map(([k]) => k).join(", ")}; plan angle ${f((M.psi * 180) / Math.PI, 0)}° each side · vertical scale exaggerated</text>`;
  } else {
    const ax = M.radius;
    levels.forEach(([k, z], i) => {
      const zf = z - T, op = i === 0 ? 1 : 0.45;
      out += pontoon(z, op);
      out += `<line x1="${X(0)}" y1="${Y(zf)}" x2="${X(ax * 0.85)}" y2="${Y(bed + 0.6)}" stroke="#eb6834" stroke-width="${i === 0 ? 3 : 2}" opacity="${op}"/>`;
    });
    out += `<line x1="${X(ax * 0.85)}" y1="${Y(bed + 0.6)}" x2="${X(ax)}" y2="${Y(bed)}" stroke="var(--ink)" stroke-width="2"/>`;
    const side = M.block.side || 0.5;
    out += `<rect x="${X(ax)}" y="${Y(bed + Math.min(side, 1.5))}" width="${Math.max(6, X(ax + side) - X(ax))}" height="${Y(bed) - Y(bed + Math.min(side, 1.5))}" fill="var(--grid)" stroke="var(--ink)"/>`;
    out += `<text x="${X(ax)}" y="${Y(bed + Math.min(side, 1.5)) - 6}" text-anchor="middle" class="lbl sm">${esc(M.block.kind === "screw" ? "Screw anchor" : M.block.kind === "drag" ? "Drag anchor" : `Block ${f(side, 1)} m`)}</text>`;
    out += `<text x="60" y="${Y(bed) + 18}" class="lbl">Elastic line ${M.count} × ${f(M.F, 0)} kN units (rated ${f(M.Fr, 0)} kN), ${f(M.Le, 1)} m of elastic, slope ${f((M.slope * 180) / Math.PI, 0)}° at LAT · T* ${f(M.gov?.T, 1)} kN · riser chain Ø${f(M.chainD, 0)}</text>`;
    out += `<text x="60" y="${Y(bed) + 34}" class="lbl sm">The elastic stretches ${f(M.tide, 2)} m from LAT to the maximum level · anchor ${f(ax, 1)} m from the fairlead · vertical scale exaggerated</text>`;
  }
  out += `</svg>`;
  return out;
}
