// The soil under any point of the plan. Without boreholes every point has the
// same layers. With them, each layer's thickness is known at each borehole and
// found in between on flat triangles joining neighbouring boreholes (Delaunay),
// so layers slope, thin out and end. Past the outermost boreholes the nearest
// edge's thickness carries on.
//
// The ground surface is taken as level; every depth is below it. Units: m.

import { loadCentre } from "./stress.js";

const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const given = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(+v);

/** A layer's thickness at borehole i: what the borehole says, or the layer's own where it says nothing. */
export const thicknessAt = (l, i) => Math.max(0, given(l.bh?.[i]) ? +l.bh[i] : num(l.thickness));

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// Whether two triangles share more than an edge or a corner.
function overlap(t, u, tol) {
  for (const [p, q] of [[t, u], [u, t]]) for (let i = 0; i < 3; i++) {
    const a = p[i], b = p[(i + 1) % 3];
    if (q.every((c) => cross(a, b, c) <= tol)) return false; // corners run anticlockwise, so all of q is outside this edge
  }
  return true;
}

/** Delaunay triangles of a few points: [[i, j, k], ...], anticlockwise. */
export function triangles(pts) {
  const n = pts.length, out = [], size = Math.max(1e-9, ...pts.map((p) => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]))), tol = 1e-9 * size * size;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const turn = cross(pts[i], pts[j], pts[k]);
    if (Math.abs(turn) <= tol) continue;
    const t = turn > 0 ? [i, j, k] : [i, k, j], [a, b, c] = t.map((m) => pts[m]);
    const empty = pts.every((p, m) => {
      if (t.includes(m)) return true;
      const [ax, ay, bx, by, cx, cy] = [a[0] - p[0], a[1] - p[1], b[0] - p[0], b[1] - p[1], c[0] - p[0], c[1] - p[1]];
      const det = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
      return det <= 1e-9 * size ** 4;
    });
    // four boreholes on a rectangle can be cut either way: the first cut stays
    if (empty && !out.some((o) => overlap(o.map((m) => pts[m]), [a, b, c], tol))) out.push(t);
  }
  return out;
}

let kept = { key: null };
function meshOf(holes) {
  const pts = holes.map((h) => [num(h.x), num(h.y)]), key = pts.join(";");
  if (kept.key === key) return kept;
  // two boreholes at one place: the first counts
  const use = pts.map((_, i) => i).filter((i) => !pts.slice(0, i).some((q) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]) < 1e-6));
  const at = use.map((i) => pts[i]), tris = triangles(at).map((t) => t.map((m) => use[m]));
  const edges = [];
  if (tris.length) {
    const seen = new Map();
    for (const t of tris) for (let i = 0; i < 3; i++) { const e = [t[i], t[(i + 1) % 3]], k = e.slice().sort((a, b) => a - b).join(); seen.set(k, seen.has(k) ? null : e); }
    edges.push(...[...seen.values()].filter(Boolean));
  } else { // in a line, or only two
    const far = use.reduce((a, i) => (Math.hypot(pts[i][0] - pts[use[0]][0], pts[i][1] - pts[use[0]][1]) > Math.hypot(pts[a][0] - pts[use[0]][0], pts[a][1] - pts[use[0]][1]) ? i : a), use[0]);
    const u = [pts[far][0] - pts[use[0]][0], pts[far][1] - pts[use[0]][1]], along = (i) => pts[i][0] * u[0] + pts[i][1] * u[1];
    const row = use.slice().sort((a, b) => along(a) - along(b));
    for (let i = 0; i + 1 < row.length; i++) edges.push([row[i], row[i + 1]]);
  }
  kept = { key, pts, use, tris, edges };
  return kept;
}

/** How much each borehole counts at (x, y): [[index, weight], ...], adding up to 1. */
export function weights(holes, x, y) {
  const m = meshOf(holes), P = [x, y];
  for (const [i, j, k] of m.tris) {
    const [a, b, c] = [m.pts[i], m.pts[j], m.pts[k]], all = cross(a, b, c), wa = cross(P, b, c) / all, wb = cross(a, P, c) / all, wc = 1 - wa - wb;
    if (wa >= -1e-9 && wb >= -1e-9 && wc >= -1e-9) return [[i, wa], [j, wb], [k, wc]];
  }
  let best = [[m.use[0], 1]], near = Infinity;
  for (const [i, j] of m.edges) {
    const a = m.pts[i], b = m.pts[j], ux = b[0] - a[0], uy = b[1] - a[1];
    const s = Math.min(1, Math.max(0, ((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy))), d = Math.hypot(x - a[0] - s * ux, y - a[1] - s * uy);
    if (d < near - 1e-12) { near = d; best = [[i, 1 - s], [j, s]]; }
  }
  return best;
}

/** The soil layers under a plan point, each with its thickness there. */
export function profileAt(project, x, y) {
  const layers = project.layers || [], holes = project.boreholes || [];
  if (!holes.length) return layers;
  const w = weights(holes, x, y);
  return layers.map((l) => ({ ...l, thickness: w.reduce((a, [i, k]) => a + k * thicknessAt(l, i), 0) }));
}

/** The project as it is under one load: the same layers everywhere, with their thickness at its centre, less those that have ended before it. */
export const under = (project, l) => ((project.boreholes || []).length ? { ...project, layers: profileAt(project, ...loadCentre(l)).filter((x) => x.thickness > 1e-6), boreholes: [] } : project);
