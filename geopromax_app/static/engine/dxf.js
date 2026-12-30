// Foundation outlines from a CAD drawing: a text DXF, any version. Closed
// polylines, circles, and loops of lines and arcs become shapes in metres;
// blocks are opened up. Everything else in the drawing is left out and counted.

const JOIN = 1e-4; // ends this near to each other, as a share of the drawing, are joined
export const DXF_UNITS = [["mm", "millimetres", 0.001], ["cm", "centimetres", 0.01], ["m", "metres", 1], ["in", "inches", 0.0254], ["ft", "feet", 0.3048]];
const INSUNITS = { 1: "in", 2: "ft", 4: "mm", 5: "cm", 6: "m" };

function pairs(text) {
  const lines = text.split(/\r\n|\r|\n/), out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) { const c = parseInt(lines[i], 10); if (!Number.isFinite(c)) throw new Error("it is damaged: a group code is not a number"); out.push([c, lines[i + 1].trim()]); }
  return out;
}

// Entities as { type, layer, g: {code: first value}, all: [[code, value]] }; a POLYLINE keeps its vertices.
function entities(list) {
  const out = [];
  let e = null, poly = null;
  for (const [c, v] of list) {
    if (c === 0) {
      e = { type: v, layer: "0", g: {}, all: [] };
      if (v === "SEQEND") poly = null; else if (v === "VERTEX" && poly) poly.pts.push(e); else { out.push(e); if (v === "POLYLINE") { poly = e; e.pts = []; } }
    } else if (e) { if (c === 8) e.layer = v; if (!(c in e.g)) e.g[c] = v; e.all.push([c, v]); }
  }
  return out;
}

// Points along an arc, both ends included.
function arc(cx, cy, r, a, b) {
  const n = Math.max(2, Math.ceil(Math.abs(b - a) / (Math.PI / 16)));
  return Array.from({ length: n + 1 }, (_, i) => { const t = a + ((b - a) * i) / n; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; });
}
// A polyline's corners with its bulges drawn out.
function bulged(v, closed) {
  const out = [];
  v.forEach(([x, y, k], i) => {
    out.push([x, y]);
    const next = v[(i + 1) % v.length];
    if (!k || (i === v.length - 1 && !closed)) return;
    const dx = next[0] - x, dy = next[1] - y, d = Math.hypot(dx, dy), t = 4 * Math.atan(k);
    if (!(d > 0)) return;
    const h = d / (2 * Math.tan(t / 2)), cx = x + dx / 2 - (dy / d) * h, cy = y + dy / 2 + (dx / d) * h, a = Math.atan2(y - cy, x - cx);
    out.push(...arc(cx, cy, Math.hypot(x - cx, y - cy), a, a + t).slice(1, -1));
  });
  return out;
}

const area = (p) => p.reduce((a, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return a + x * v - u * y; }, 0) / 2;

// Corners that turn: repeats and points along a straight side are dropped.
function corners(p, tol) {
  let q = p.filter((a, i) => { const b = p[(i + p.length - 1) % p.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > tol; });
  q = q.filter((b, i) => { const a = q[(i + q.length - 1) % q.length], c = q[(i + 1) % q.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); return l <= tol || Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / l > tol; });
  return q;
}

/** A closed outline (m) as a rectangle where it is one, else as a polygon. */
export function shapeOf(layer, pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), p = corners(pts, 1e-4 * size);
  if (p.length < 3 || Math.abs(area(p)) < 1e-6 * size * size) return null;
  if (p.length === 4) {
    const side = (i) => { const a = p[i], b = p[(i + 1) % 4]; return [b[0] - a[0], b[1] - a[1]]; }, len = (v) => Math.hypot(...v), s = [0, 1, 2, 3].map(side);
    if ([0, 1, 2, 3].every((i) => Math.abs(s[i][0] * s[(i + 1) % 4][0] + s[i][1] * s[(i + 1) % 4][1]) < 2e-3 * len(s[i]) * len(s[(i + 1) % 4]))) {
      // B lies along the side nearest to x
      let i = Math.abs(s[0][0]) / len(s[0]) >= Math.SQRT1_2 - 1e-9 ? 0 : 1, a = (Math.atan2(s[i][1], s[i][0]) * 180) / Math.PI;
      a = a > 90 ? a - 180 : a <= -90 ? a + 180 : a;
      return { layer, kind: "rect", x: (p[0][0] + p[2][0]) / 2, y: (p[0][1] + p[2][1]) / 2, B: len(s[i]), L: len(s[1 - i]), angle: Math.abs(a) < 0.02 ? 0 : a };
    }
  }
  return { layer, kind: "polygon", pts: p };
}

// Lines and arcs whose ends meet, joined into closed loops.
function loops(parts, tol) {
  const left = parts.slice(), out = [], near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  let open = 0;
  while (left.length) {
    let path = left.pop(), n = 1;
    while (!near(path[0], path.at(-1)) || path.length < 3) {
      const end = path.at(-1), i = left.findIndex((q) => near(q[0], end) || near(q.at(-1), end));
      if (i < 0) break;
      const q = left.splice(i, 1)[0];
      path = path.concat((near(q[0], end) ? q : q.slice().reverse()).slice(1)); n++;
    }
    if (path.length > 3 && near(path[0], path.at(-1))) out.push(path.slice(0, -1)); else open += n;
  }
  return { out, open };
}

/** Read a DXF: { unit, shapes (in drawing units), layers: [{ name, n }], left }. `left` counts what was not a closed outline. */
export function readDxf(text) {
  if (/^AutoCAD Binary DXF/.test(text)) throw new Error("it is a binary DXF. Save it again as a text (ASCII) DXF");
  if (/^AC10\d\d/.test(text)) throw new Error("it is a DWG file. Save it as DXF in your CAD program");
  const all = pairs(text), sections = {}, blocks = {};
  for (let i = 0; i < all.length; i++) if (all[i][0] === 0 && all[i][1] === "SECTION") {
    const name = all[i + 1]?.[1], from = i + 2;
    while (i < all.length && !(all[i][0] === 0 && all[i][1] === "ENDSEC")) i++;
    sections[name] = all.slice(from, i);
  }
  if (!sections.ENTITIES) throw new Error("it is not a DXF drawing, or it has no entities");
  const head = sections.HEADER || [], at = head.findIndex(([c, v]) => c === 9 && v === "$INSUNITS"), unit = at >= 0 ? INSUNITS[+head[at + 1]?.[1]] || null : null;
  let open = null;
  for (const e of entities(sections.BLOCKS || [])) if (e.type === "BLOCK") open = blocks[e.g[2]] = { x: +e.g[10] || 0, y: +e.g[20] || 0, list: [] }; else if (e.type === "ENDBLK") open = null; else if (open) open.list.push(e);

  const closed = [], bits = {};
  let left = 0;
  const walk = (list, place, on, depth) => {
    for (const e of list) {
      const g = (c, d = 0) => (Number.isFinite(+e.g[c]) ? +e.g[c] : d), layer = on && e.layer === "0" ? on : e.layer, flip = g(230, 1) < 0 ? -1 : 1;
      if (g(67) === 1) continue; // drawn on a layout sheet, not in the model
      const put = ([x, y]) => place([x * flip, y]), keep = (pts, shut) => (shut ? closed.push([layer, pts.map(put)]) : (bits[layer] ||= []).push(pts.map(put)));
      if (e.type === "LWPOLYLINE" || e.type === "POLYLINE") {
        const v = [];
        if (e.pts) for (const p of e.pts) v.push([+p.g[10] || 0, +p.g[20] || 0, +p.g[42] || 0]);
        else for (const [c, x] of e.all) if (c === 10) v.push([+x, 0, 0]); else if (c === 20 && v.length) v.at(-1)[1] = +x; else if (c === 42 && v.length) v.at(-1)[2] = +x;
        if (v.length < 2 || (e.pts && g(70) & 80)) { left++; continue; } // 80: a mesh, not an outline
        const shut = !!(g(70) & 1), ends = Math.hypot(v[0][0] - v.at(-1)[0], v[0][1] - v.at(-1)[1]) < 1e-9 && v.length > 3;
        keep(bulged(v, shut), shut || ends);
      } else if (e.type === "LINE") keep([[g(10), g(20)], [g(11), g(21)]], false);
      else if (e.type === "ARC") { const a = (g(50) * Math.PI) / 180; let b = (g(51) * Math.PI) / 180; if (b <= a) b += 2 * Math.PI; keep(arc(g(10), g(20), g(40), a, b), false); }
      else if (e.type === "CIRCLE") {
        const c = put([g(10), g(20)]), p = put([g(10) + g(40), g(20)]), q = put([g(10), g(20) + g(40)]), r = Math.hypot(p[0] - c[0], p[1] - c[1]);
        if (Math.abs(r - Math.hypot(q[0] - c[0], q[1] - c[1])) < 1e-6 * r) closed.push([layer, { x: c[0], y: c[1], R: r }]); else keep(arc(g(10), g(20), g(40), 0, 2 * Math.PI).slice(0, -1), true);
      } else if (e.type === "INSERT" && blocks[e.g[2]] && depth < 8) {
        const b = blocks[e.g[2]], a = (g(50) * Math.PI) / 180, sx = g(41, 1), sy = g(42, 1), nx = Math.max(1, g(70, 1)), ny = Math.max(1, g(71, 1));
        for (let i = 0; i < nx * ny; i++) {
          const ox = (i % nx) * g(44), oy = Math.floor(i / nx) * g(45);
          walk(b.list, ([x, y]) => { const u = (x - b.x) * sx + ox, v = (y - b.y) * sy + oy; return put([g(10) + u * Math.cos(a) - v * Math.sin(a), g(20) + u * Math.sin(a) + v * Math.cos(a)]); }, layer, depth + 1);
        }
      } else left++;
      if (closed.length > 5000) throw new Error("it has more than 5,000 outlines. Save only the foundation layers to a new DXF");
    }
  };
  walk(entities(sections.ENTITIES), (p) => p, null, 0);
  for (const [layer, list] of Object.entries(bits)) {
    const xs = list.flat().map((p) => p[0]), ys = list.flat().map((p) => p[1]), span = (v) => v.reduce((a, b) => Math.max(a, b), -Infinity) - v.reduce((a, b) => Math.min(a, b), Infinity);
    const r = loops(list, JOIN * Math.max(span(xs), span(ys)));
    left += r.open;
    for (const p of r.out) closed.push([layer, p]);
  }
  const shapes = closed.map(([layer, p]) => (Array.isArray(p) ? shapeOf(layer, p) : p.R > 0 ? { layer, kind: "circle", ...p } : null)).filter(Boolean);
  // the same outline drawn twice counts once
  const seen = new Set(), own = shapes.filter((s) => { const k = JSON.stringify([s.layer, s.kind, ...(s.pts ? s.pts.flat() : [s.x, s.y, s.R ?? s.B, s.L]).map((v) => +(v || 0).toPrecision(8))]); return !seen.has(k) && seen.add(k); });
  if (!own.length) throw new Error("no closed outlines were found in it. Draw each foundation as a closed polyline, a circle, or lines that meet at their ends");
  const count = new Map();
  for (const s of own) count.set(s.layer, (count.get(s.layer) || 0) + 1);
  return { unit, shapes: own, layers: [...count].map(([name, n]) => ({ name, n })), left };
}

/** The shapes on the chosen layers in metres, moved so that their middle is at (0, 0) when `centre` is set. */
export function placeShapes(shapes, names, scale, centre) {
  const use = shapes.filter((s) => names.includes(s.layer)), box = [Infinity, -Infinity, Infinity, -Infinity];
  for (const s of use) for (const [x, y] of s.pts || [[s.x, s.y]]) { box[0] = Math.min(box[0], x); box[1] = Math.max(box[1], x); box[2] = Math.min(box[2], y); box[3] = Math.max(box[3], y); }
  const dx = centre && use.length ? (box[0] + box[1]) / 2 : 0, dy = centre && use.length ? (box[2] + box[3]) / 2 : 0, r = (v) => +v.toFixed(3);
  return use.map((s) => {
    const out = { layer: s.layer, kind: s.kind };
    if (s.pts) out.pts = s.pts.map(([x, y]) => [r((x - dx) * scale), r((y - dy) * scale)]); else Object.assign(out, { x: r((s.x - dx) * scale), y: r((s.y - dy) * scale) });
    if (s.R) out.R = r(s.R * scale);
    if (s.B) Object.assign(out, { B: r(s.B * scale), L: r(s.L * scale), angle: +s.angle.toFixed(2) });
    return out;
  });
}
