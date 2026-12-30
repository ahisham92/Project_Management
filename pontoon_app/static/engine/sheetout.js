// Drawing sheets as plain vector entities, and the three writers that turn them into files:
// SVG (the preview in the page), PDF (vector, one page per sheet, for printing and issue) and
// DXF (AutoCAD R12 ASCII, every sheet side by side in model space, for AutoCAD and for Revit:
// Insert → Import CAD into a drafting view or a sheet).
//
// Paper units: millimetres, y up from the bottom left of the sheet. Every entity sits on a layer
// that carries its colour, line weight and line type, so the same layer names appear in all three.

/** Layers: AutoCAD colour index, screen/print colour, pen width (mm) and line type. */
export const LAYERS = {
  "S-SHEET":   { aci: 7, rgb: "#1d1f23", lw: 0.50, lt: "CONTINUOUS" },
  "S-TITLE":   { aci: 7, rgb: "#1d1f23", lw: 0.25, lt: "CONTINUOUS" },
  "S-TEXT":    { aci: 7, rgb: "#1d1f23", lw: 0.18, lt: "CONTINUOUS" },
  "S-DIMS":    { aci: 3, rgb: "#1b7a4a", lw: 0.18, lt: "CONTINUOUS" },
  "S-PONT":    { aci: 4, rgb: "#1d1f23", lw: 0.50, lt: "CONTINUOUS" },
  "S-PONT-HID":{ aci: 4, rgb: "#5a6270", lw: 0.25, lt: "HIDDEN" },
  "S-CONC":    { aci: 8, rgb: "#7c7f86", lw: 0.13, lt: "CONTINUOUS" },
  "S-EPS":     { aci: 9, rgb: "#a7aab0", lw: 0.13, lt: "CONTINUOUS" },
  "S-REBAR":   { aci: 1, rgb: "#c8283c", lw: 0.35, lt: "CONTINUOUS" },
  "S-STEEL":   { aci: 5, rgb: "#1f4fa8", lw: 0.35, lt: "CONTINUOUS" },
  "S-PILE":    { aci: 6, rgb: "#6b2fa0", lw: 0.50, lt: "CONTINUOUS" },
  "S-CHAIN":   { aci: 30, rgb: "#c25a12", lw: 0.35, lt: "CONTINUOUS" },
  "S-GANG":    { aci: 5, rgb: "#1f4fa8", lw: 0.35, lt: "CONTINUOUS" },
  "S-BOAT":    { aci: 8, rgb: "#8a8f98", lw: 0.18, lt: "DASHED" },
  "S-WATER":   { aci: 150, rgb: "#2a78d6", lw: 0.25, lt: "DASHED" },
  "S-SEABED":  { aci: 42, rgb: "#8a6a2c", lw: 0.35, lt: "CONTINUOUS" },
  "S-CENTRE":  { aci: 1, rgb: "#c8283c", lw: 0.13, lt: "CENTER" },
  "S-NOTE":    { aci: 2, rgb: "#9a6b00", lw: 0.18, lt: "CONTINUOUS" },
};
const layer = (L) => LAYERS[L] || LAYERS["S-TEXT"];
const DASH = { CONTINUOUS: null, DASHED: [3, 1.5], HIDDEN: [1.5, 1], CENTER: [8, 1.5, 1.5, 1.5] };

// Helvetica advance widths (1/1000 em) for 32..126: the PDF uses the standard font, the SVG asks
// for Helvetica/Arial, so centred and right-aligned text lands in the same place in both.
const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
/** Width of a text in mm at height h (cap height ≈ 0.72 em, so the em is h / 0.72). */
export function textWidth(s, h, bold = false) {
  let w = 0;
  for (const ch of pdfText(s)) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? HW[c - 32] : 556; }
  return (w / 1000) * (h / 0.72) * (bold ? 1.06 : 1);
}

/** Text as WinAnsi (the PDF standard fonts): characters outside it written out. */
const WIN = { "–": "\x96", "—": "\x97", "·": "\xb7", "×": "\xd7", "°": "\xb0", "²": "\xb2", "³": "\xb3", "Ø": "\xd8", "±": "\xb1", "µ": "\xb5", "′": "'", "’": "\x92", "‘": "\x91", "“": "\x93", "”": "\x94", "é": "\xe9", "½": "\xbd", "¼": "\xbc" };
const SPELL = { "φ": "phi ", "≥": ">=", "≤": "<=", "→": "->", "≈": "~", "Δ": "delta ", "δ": "delta ", "λ": "lambda", "√": "sqrt", "θ": "theta", "⁴": "^4", "∅": "\xd8", "−": "-", "…": "...", "✕": "x", "✓": "OK" };
export function pdfText(s) {
  return String(s ?? "").replace(/[^\x20-\x7e]/g, (ch) => WIN[ch] ?? SPELL[ch] ?? (ch.charCodeAt(0) < 256 ? ch : "?"));
}
/** DXF R12 text: AutoCAD control codes for degree, plus-minus and diameter, \U+ for the rest. */
export function dxfText(s) {
  return String(s ?? "").replace(/[^\x20-\x7e]/g, (ch) => {
    if (ch === "°") return "%%d";
    if (ch === "±") return "%%p";
    if (ch === "Ø" || ch === "∅") return "%%c";
    if (ch === "−" || ch === "–" || ch === "—") return "-";
    if (SPELL[ch] && ch !== "φ") return SPELL[ch];
    return `\\U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
  });
}

// ------------------------------------------------------------------ the sheet

/** A sheet of entities in paper millimetres. */
export class Sheet {
  constructor(no, title, size = [841, 594]) {
    this.no = no; this.title = title; this.W = size[0]; this.H = size[1]; this.ents = []; this.views = [];
  }
  line(x1, y1, x2, y2, L = "S-TEXT") { this.ents.push({ t: "l", p: [x1, y1, x2, y2], L }); return this; }
  poly(pts, L = "S-TEXT", { closed = false, fill = null } = {}) { if (pts.length > 1) this.ents.push({ t: "pl", pts, c: closed, L, fill }); return this; }
  rect(x0, y0, x1, y1, L = "S-TEXT", opt = {}) { return this.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], L, { closed: true, ...opt }); }
  circle(x, y, r, L = "S-TEXT", { fill = null } = {}) { this.ents.push({ t: "c", p: [x, y], r, L, fill }); return this; }
  /** Arc from a0 to a1 degrees, anticlockwise. */
  arc(x, y, r, a0, a1, L = "S-TEXT") { this.ents.push({ t: "a", p: [x, y], r, a0, a1, L }); return this; }
  /** Text: h is the cap height in mm; al l|c|r; va b|m|t; rot in degrees. */
  text(x, y, s, { h = 2.5, al = "l", va = "b", rot = 0, L = "S-TEXT", bold = false } = {}) {
    if (s === undefined || s === null || s === "") return this;
    this.ents.push({ t: "x", p: [x, y], s: String(s), h, al, va, rot, L, b: bold }); return this;
  }
  /** Several lines of text downwards from (x, y), wrapped at width w (mm). Returns the y below the last line. */
  para(x, y, s, w, { h = 2.5, gap = 1.6, L = "S-TEXT", bold = false } = {}) {
    for (const ln of wrap(s, w, h, bold)) { this.text(x, y - h, ln, { h, L, bold }); y -= h * gap; }
    return y;
  }
  /** A small filled arrowhead at (x, y) pointing along angle a (radians). */
  arrow(x, y, a, L = "S-DIMS", len = 2.5) {
    const w = len * 0.3, c = Math.cos(a), s = Math.sin(a);
    const pts = [[x, y], [x - len * c + w * s, y - len * s - w * c], [x - len * c - w * s, y - len * s + w * c]];
    this.ents.push({ t: "pl", pts, c: true, L, fill: true }); return this;
  }
  /** A 45° architectural tick (the Australian structural dimension terminator). */
  tick(x, y, a, L = "S-DIMS", len = 1.6) {
    const c = Math.cos(a + Math.PI / 4) * len, s = Math.sin(a + Math.PI / 4) * len;
    return this.line(x - c, y - s, x + c, y + s, L);
  }
  /**
   * Linear dimension between two paper points, measured along the line between them, with its
   * line offset by off (mm, to the left of the direction p1 → p2) and the text t above the line.
   */
  dim(x1, y1, x2, y2, off, t, opts = {}) {
    const { L = "S-DIMS", h = 2.2, ext = true } = opts;
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    if (len < 1e-6) return this;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const a1 = [x1 + nx * off, y1 + ny * off], a2 = [x2 + nx * off, y2 + ny * off];
    if (ext) {
      const sg = Math.sign(off) || 1, g = 1.0 * sg, o = 1.5 * sg;
      this.line(x1 + nx * g, y1 + ny * g, a1[0] + nx * o, a1[1] + ny * o, L);
      this.line(x2 + nx * g, y2 + ny * g, a2[0] + nx * o, a2[1] + ny * o, L);
    }
    const ang = Math.atan2(dy, dx);
    this.line(a1[0] - ux * 1.5, a1[1] - uy * 1.5, a2[0] + ux * 1.5, a2[1] + uy * 1.5, L);
    this.tick(a1[0], a1[1], ang, L); this.tick(a2[0], a2[1], ang, L);
    let rot = (ang * 180) / Math.PI, sgn = 1;
    if (rot > 90.01 || rot < -89.99) { rot += 180; sgn = -1; }
    const tw = textWidth(t, h);
    const mx = (a1[0] + a2[0]) / 2, my = (a1[1] + a2[1]) / 2;
    const fits = tw + 2 < len;
    // text that does not fit goes outside, beyond the first tick (or the second, when asked)
    const out = opts.outside === "end" ? 1 : -1;
    const ox = out > 0 ? a2[0] + ux * (tw / 2 + 3) : a1[0] - ux * (tw / 2 + 3), oy = out > 0 ? a2[1] + uy * (tw / 2 + 3) : a1[1] - uy * (tw / 2 + 3);
    const px = fits ? mx : ox, py = fits ? my : oy;
    this.text(px + nx * 0.9 * sgn, py + ny * 0.9 * sgn, t, { h, al: "c", va: "b", rot, L });
    return this;
  }
  /** A leader: arrow at (x, y), elbow at (ex, ey), text beyond the elbow. */
  leader(x, y, ex, ey, lines, { L = "S-TEXT", h = 2.2 } = {}) {
    const right = ex >= x, tx = ex + (right ? 6 : -6);
    this.line(x, y, ex, ey, L).line(ex, ey, tx, ey, L).arrow(x, y, Math.atan2(y - ey, x - ex), L, 2.2);
    const ls = Array.isArray(lines) ? lines : [lines];
    ls.forEach((t, i) => this.text(tx + (right ? 1 : -1), ey + 0.8 - i * h * 1.5 + ((ls.length - 1) * h * 1.5) / 2, t, { h, al: right ? "l" : "r", va: "m", L }));
    return this;
  }
  /** Level marker: a triangle on the line at (x, y) with "name RL ±0.000". */
  level(x, y, name, rl, { L = "S-TEXT", h = 2.2, right = true, len = 14 } = {}) {
    this.poly([[x, y], [x - 1.6, y + 2.6], [x + 1.6, y + 2.6]], L, { closed: true, fill: true });
    const tx = right ? x + 2.5 : x - 2.5;
    this.line(x, y + 2.6, right ? x + len : x - len, y + 2.6, L);
    this.text(tx, y + 3.4, `${name} RL ${rlTxt(rl)}`, { h, al: right ? "l" : "r", L });
    return this;
  }
  /** Concrete / ground hatching: parallel lines at angle (deg) and spacing (mm) clipped to a polygon. */
  hatch(pts, { L = "S-CONC", ang = 45, gap = 2 } = {}) {
    for (const seg of hatchLines(pts, ang, gap)) this.line(seg[0], seg[1], seg[2], seg[3], L);
    return this;
  }
  /** A table: columns [{h: heading, w: width mm, al}] and rows of cell texts; returns its height. */
  table(x, y, cols, rows, { h = 2.2, rowH = 5.5, head = 7, L = "S-TEXT" } = {}) {
    const W = cols.reduce((t, c) => t + c.w, 0), Ht = head + rows.length * rowH;
    this.rect(x, y - Ht, x + W, y, "S-TITLE");
    this.line(x, y - head, x + W, y - head, "S-TITLE");
    let cx = x;
    cols.forEach((c, i) => {
      if (i) this.line(cx, y, cx, y - Ht, "S-TITLE");
      this.text(cx + c.w / 2, y - head / 2, c.h, { h, al: "c", va: "m", L, bold: true });
      rows.forEach((r, j) => {
        const v = r[i], al = c.al || (i ? "c" : "l");
        const tx = al === "l" ? cx + 1.5 : al === "r" ? cx + c.w - 1.5 : cx + c.w / 2;
        this.text(tx, y - head - j * rowH - rowH / 2, v, { h: h * 0.95, al, va: "m", L });
      });
      cx += c.w;
    });
    for (let j = 1; j < rows.length; j++) this.line(x, y - head - j * rowH, x + W, y - head - j * rowH, "S-CONC");
    return Ht;
  }
}

export const rlTxt = (v) => (Number.isFinite(v) ? `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(3)}` : "–");

/** Word-wrap a text to a width in mm. */
export function wrap(s, w, h, bold = false) {
  const out = [];
  for (const para of String(s).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      const t = line ? `${line} ${word}` : word;
      if (textWidth(t, h, bold) > w && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

/** Hatch segments: lines at angle ang (deg), gap apart, clipped to a convex or concave polygon (even–odd). */
export function hatchLines(pts, ang, gap) {
  const a = (ang * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
  const proj = pts.map(([x, y]) => x * nx + y * ny);
  const lo = Math.min(...proj), hi = Math.max(...proj), segs = [];
  for (let d = Math.ceil(lo / gap) * gap; d <= hi; d += gap) {
    const ts = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      const p1 = x1 * nx + y1 * ny - d, p2 = x2 * nx + y2 * ny - d;
      if ((p1 < 0) !== (p2 < 0)) { const t = p1 / (p1 - p2); const X = x1 + t * (x2 - x1), Y = y1 + t * (y2 - y1); ts.push(X * ux + Y * uy); }
    }
    ts.sort((p, q) => p - q);
    for (let k = 0; k + 1 < ts.length; k += 2) {
      const s0 = ts[k], s1 = ts[k + 1];
      segs.push([s0 * ux + d * nx, s0 * uy + d * ny, s1 * ux + d * nx, s1 * uy + d * ny]);
    }
  }
  return segs;
}

// ------------------------------------------------------------------ SVG

const xmlEsc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r2 = (v) => (Math.round(v * 100) / 100).toString();
const tint = (rgb) => rgb + "26";

export function toSVG(sheet, { cls = "sheet-svg" } = {}) {
  const H = sheet.H, Y = (y) => r2(H - y);
  let out = `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" viewBox="0 0 ${sheet.W} ${sheet.H}" width="${sheet.W}mm" height="${sheet.H}mm" font-family="Helvetica, Arial, sans-serif"><rect width="${sheet.W}" height="${sheet.H}" fill="#fff"/>`;
  for (const e of sheet.ents) {
    const ly = layer(e.L), d = DASH[ly.lt];
    const st = `stroke="${ly.rgb}" stroke-width="${ly.lw}"${d ? ` stroke-dasharray="${d.join(" ")}"` : ""}`;
    if (e.t === "l") out += `<line x1="${r2(e.p[0])}" y1="${Y(e.p[1])}" x2="${r2(e.p[2])}" y2="${Y(e.p[3])}" ${st}/>`;
    else if (e.t === "pl") {
      const pts = e.pts.map(([x, y]) => `${r2(x)},${Y(y)}`).join(" ");
      const fill = e.fill === true ? ly.rgb : e.fill ? e.fill : "none";
      out += `<${e.c ? "polygon" : "polyline"} points="${pts}" fill="${fill}" ${st}/>`;
    } else if (e.t === "c") out += `<circle cx="${r2(e.p[0])}" cy="${Y(e.p[1])}" r="${r2(e.r)}" fill="${e.fill === true ? ly.rgb : e.fill || "none"}" ${st}/>`;
    else if (e.t === "a") {
      const p0 = [e.p[0] + e.r * Math.cos((e.a0 * Math.PI) / 180), e.p[1] + e.r * Math.sin((e.a0 * Math.PI) / 180)];
      const p1 = [e.p[0] + e.r * Math.cos((e.a1 * Math.PI) / 180), e.p[1] + e.r * Math.sin((e.a1 * Math.PI) / 180)];
      const sweep = (((e.a1 - e.a0) % 360) + 360) % 360;
      out += `<path d="M${r2(p0[0])} ${Y(p0[1])} A${r2(e.r)} ${r2(e.r)} 0 ${sweep > 180 ? 1 : 0} 0 ${r2(p1[0])} ${Y(p1[1])}" fill="none" ${st}/>`;
    } else if (e.t === "x") {
      const anchor = { l: "start", c: "middle", r: "end" }[e.al];
      const dy = e.va === "m" ? e.h / 2 : e.va === "t" ? e.h : 0;
      const fs = e.h / 0.72;
      out += `<text x="${r2(e.p[0])}" y="${Y(e.p[1])}" font-size="${r2(fs)}" text-anchor="${anchor}" fill="${ly.rgb}"${e.b ? ' font-weight="bold"' : ""} transform="rotate(${r2(-e.rot)} ${r2(e.p[0])} ${Y(e.p[1])}) translate(0 ${r2(dy)})">${xmlEsc(e.s)}</text>`;
    }
  }
  return out + "</svg>";
}

// ------------------------------------------------------------------ PDF

const hex = (rgb) => [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16) / 255);
const pn = (v) => (Math.round(v * 1000) / 1000).toString();

/** Every sheet as one page of a vector PDF (1.4, uncompressed, Helvetica). Returns the bytes. */
export function toPDF(sheets, { title = "Drawings", author = "" } = {}) {
  const k = 72 / 25.4;
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  const esc = (s) => pdfText(s).replace(/[\\()]/g, (c) => "\\" + c);
  const catalog = add(null), pages = add(null);
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const gs = add("<< /Type /ExtGState /ca 0.15 >>");
  const kids = [];
  for (const sh of sheets) {
    const c = [`${pn(k)} 0 0 ${pn(k)} 0 0 cm`, "1 J 1 j"];
    let cur = "";
    const pen = (ly) => {
      const d = DASH[ly.lt], key = `${ly.rgb}|${ly.lw}|${ly.lt}`;
      if (key === cur) return;
      cur = key;
      const [r, g, b] = hex(ly.rgb);
      c.push(`${pn(r)} ${pn(g)} ${pn(b)} RG ${pn(r)} ${pn(g)} ${pn(b)} rg ${pn(ly.lw)} w ${d ? `[${d.join(" ")}] 0 d` : "[] 0 d"}`);
    };
    const path = (pts, closed) => pts.map(([x, y], i) => `${pn(x)} ${pn(y)} ${i ? "l" : "m"}`).join(" ") + (closed ? " h" : "");
    for (const e of sh.ents) {
      const ly = layer(e.L);
      if (e.t === "pl" && e.fill && e.fill !== true) {
        const [r, g, b] = hex(e.fill.slice(0, 7));
        c.push(`q /GS1 gs ${pn(r)} ${pn(g)} ${pn(b)} rg ${path(e.pts, true)} f Q`);
      }
      pen(ly);
      if (e.t === "l") c.push(`${pn(e.p[0])} ${pn(e.p[1])} m ${pn(e.p[2])} ${pn(e.p[3])} l S`);
      else if (e.t === "pl") c.push(`${path(e.pts, e.c)} ${e.fill === true ? "B" : "S"}`);
      else if (e.t === "c" || e.t === "a") {
        const a0 = e.t === "c" ? 0 : e.a0, a1 = e.t === "c" ? 360 : e.a1 < e.a0 ? e.a1 + 360 : e.a1;
        const n = Math.max(8, Math.ceil(((a1 - a0) / 360) * 64));
        const pts = Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [e.p[0] + e.r * Math.cos(a), e.p[1] + e.r * Math.sin(a)]; });
        c.push(`${path(pts, e.t === "c")} ${e.t === "c" && e.fill === true ? "B" : "S"}`);
      } else if (e.t === "x") {
        const fs = e.h / 0.72, w = textWidth(e.s, e.h, e.b);
        const dx = e.al === "c" ? -w / 2 : e.al === "r" ? -w : 0, dy = e.va === "m" ? -e.h / 2 : e.va === "t" ? -e.h : 0;
        const a = (e.rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
        const x = e.p[0] + dx * ca - dy * sa, y = e.p[1] + dx * sa + dy * ca;
        c.push(`BT /${e.b ? "F2" : "F1"} ${pn(fs)} Tf ${pn(ca)} ${pn(sa)} ${pn(-sa)} ${pn(ca)} ${pn(x)} ${pn(y)} Tm (${esc(e.s)}) Tj ET`);
      }
    }
    const stream = c.join("\n");
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${pn(sh.W * k)} ${pn(sh.H * k)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> /ExtGState << /GS1 ${gs} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
  objs[pages - 1] = `<< /Type /Pages /Kids [${kids.map((i) => `${i} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  const info = add(`<< /Title (${esc(title)}) /Author (${esc(author)}) /Creator (Pontoon) /Producer (Pontoon) >>`);
  let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offs = [];
  objs.forEach((b, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

// ------------------------------------------------------------------ DXF

/** Every sheet in one DXF (AutoCAD R12, ASCII, millimetres), side by side 50 mm apart along x. */
export function toDXF(sheets) {
  const o = [];
  const g = (code, v) => { o.push(String(code), typeof v === "number" ? dn(v) : String(v)); };
  const dn = (v) => (Number.isFinite(v) ? (Math.round(v * 1e4) / 1e4).toString() : "0");
  const offs = []; let x = 0;
  for (const s of sheets) { offs.push(x); x += s.W + 50; }
  const W = Math.max(1, x - 50), H = Math.max(...sheets.map((s) => s.H), 1);
  g(0, "SECTION"); g(2, "HEADER");
  g(9, "$ACADVER"); g(1, "AC1009");
  g(9, "$INSBASE"); g(10, 0); g(20, 0); g(30, 0);
  g(9, "$EXTMIN"); g(10, 0); g(20, 0); g(30, 0);
  g(9, "$EXTMAX"); g(10, W); g(20, H); g(30, 0);
  g(9, "$LIMMIN"); g(10, 0); g(20, 0);
  g(9, "$LIMMAX"); g(10, W); g(20, H);
  g(9, "$LTSCALE"); g(40, 1);
  g(9, "$MEASUREMENT"); g(70, 1);
  g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "TABLES");
  const ltypes = { CONTINUOUS: ["Solid line", []], DASHED: ["Dashed __ __", [3, -1.5]], HIDDEN: ["Hidden _ _", [1.5, -1]], CENTER: ["Center ____ _ ____", [8, -1.5, 1.5, -1.5]] };
  g(0, "TABLE"); g(2, "LTYPE"); g(70, Object.keys(ltypes).length);
  for (const [name, [desc, pat]] of Object.entries(ltypes)) {
    g(0, "LTYPE"); g(2, name); g(70, 0); g(3, desc); g(72, 65); g(73, pat.length); g(40, pat.reduce((t, v) => t + Math.abs(v), 0));
    for (const v of pat) g(49, v);
  }
  g(0, "ENDTAB");
  g(0, "TABLE"); g(2, "LAYER"); g(70, Object.keys(LAYERS).length + 1);
  g(0, "LAYER"); g(2, "0"); g(70, 0); g(62, 7); g(6, "CONTINUOUS");
  for (const [name, ly] of Object.entries(LAYERS)) { g(0, "LAYER"); g(2, name); g(70, 0); g(62, ly.aci); g(6, ly.lt); }
  g(0, "ENDTAB");
  g(0, "TABLE"); g(2, "STYLE"); g(70, 1);
  g(0, "STYLE"); g(2, "STANDARD"); g(70, 0); g(40, 0); g(41, 0.9); g(50, 0); g(71, 0); g(42, 2.5); g(3, "txt"); g(4, "");
  g(0, "ENDTAB");
  g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "ENTITIES");
  sheets.forEach((s, si) => {
    const X = offs[si];
    for (const e of s.ents) {
      if (e.t === "l") { g(0, "LINE"); g(8, e.L); g(10, e.p[0] + X); g(20, e.p[1]); g(30, 0); g(11, e.p[2] + X); g(21, e.p[3]); g(31, 0); }
      else if (e.t === "pl") {
        if (e.fill === true && e.pts.length === 3) {
          // small filled arrowheads and markers as SOLID
          const [a, b, c] = e.pts;
          g(0, "SOLID"); g(8, e.L); g(10, a[0] + X); g(20, a[1]); g(30, 0); g(11, b[0] + X); g(21, b[1]); g(31, 0); g(12, c[0] + X); g(22, c[1]); g(32, 0); g(13, c[0] + X); g(23, c[1]); g(33, 0);
          continue;
        }
        g(0, "POLYLINE"); g(8, e.L); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, e.c ? 1 : 0);
        for (const [px, py] of e.pts) { g(0, "VERTEX"); g(8, e.L); g(10, px + X); g(20, py); g(30, 0); }
        g(0, "SEQEND"); g(8, e.L);
      } else if (e.t === "c") { g(0, "CIRCLE"); g(8, e.L); g(10, e.p[0] + X); g(20, e.p[1]); g(30, 0); g(40, e.r); }
      else if (e.t === "a") { g(0, "ARC"); g(8, e.L); g(10, e.p[0] + X); g(20, e.p[1]); g(30, 0); g(40, e.r); g(50, e.a0); g(51, e.a1); }
      else if (e.t === "x") {
        const h72 = { l: 0, c: 1, r: 2 }[e.al], v73 = { b: 0, m: 2, t: 3 }[e.va] ?? 0;
        g(0, "TEXT"); g(8, e.L); g(10, e.p[0] + X); g(20, e.p[1]); g(30, 0); g(40, e.h); g(1, dxfText(e.s));
        if (e.rot) g(50, e.rot);
        g(41, 0.9); g(7, "STANDARD");
        if (h72 || v73) { g(72, h72); g(11, e.p[0] + X); g(21, e.p[1]); g(31, 0); g(73, v73); }
        else g(73, 0);
      }
    }
  });
  g(0, "ENDSEC"); g(0, "EOF");
  return o.join("\r\n") + "\r\n";
}
