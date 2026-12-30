// Where everything is, in one place, for the 3D view and the IFC export alike.
// x along the arms (0 at the landward end of each arm), y across them, z up from Chart Datum (m).
// Layouts: one arm; an arm with a landward walkway (L); an arm with a T-head; several arms off a
// spine walkway at x < 0 (comb); two arms joined by a head (U); or runs drawn by the user (custom).
// Berths: finger pontoons, alongside the walkway (ferry, work boats), or jet-ski ports.
// Moorings: guide piles, chains, elastic lines, or fixed arms to a quay wall.
// Every item is an axis-aligned box, a line or a straight member, so the same list draws in
// three.js and exports to IFC.

export function layoutGeometry(r, levelKey = "HAT") {
  const lay = r.layout, v = r.vessel, lv = r.levels[levelKey];
  const walk = r.floats.walkway, fin = r.floats.finger;
  const Tw = walk.ini.T, Tf = fin ? fin.ini.T : Tw;
  const items = [];
  const zw0 = lv - Tw, zw1 = zw0 + walk.sec.deck;
  const mt = r.piles.type || "piles";
  const lines = mt !== "piles";
  const landing = r.gangwayDesign?.landing;
  const spacing = Math.max(2, +(lines ? r.project.mooring.spacing : r.project.piles.spacing) || 12);
  let mn = 0, fn = 0, bn = 0, pn = 0, cn = 0, an = 0;

  /** Walkway modules from (x0, y0) along x or y, in direction dir (+1/−1). */
  const addModules = (prefix, x0, y0, along, count, width, landingIndex = -1, dir = 1) => {
    for (let i = 0; i < count; i++) {
      const W = i === landingIndex && landing ? landing.B : width;
      const s0 = i * lay.moduleL, s1 = (i + 1) * lay.moduleL - 0.05;
      const a0 = dir > 0 ? s0 : -s1, a1 = dir > 0 ? s1 : -s0;
      const box = along === "x"
        ? { x0: x0 + a0, x1: x0 + a1, y0: y0 - W / 2, y1: y0 + W / 2 }
        : { x0: x0 - W / 2, x1: x0 + W / 2, y0: y0 + a0, y1: y0 + a1 };
      items.push({ kind: "walkway", name: `${prefix}${++mn}`, along, ...box, z0: zw0, z1: zw1, draft: Tw, landing: i === landingIndex && landing && landing.B > width, landingKind: i === landingIndex && landing ? landing.kind : null });
    }
  };

  /** Where the anchor of a line ends up, and the line itself, from a fairlead at (x, y, zf). */
  const addLine = (x, y, zf, dx, dy) => {
    const M = r.piles, bed = +r.project.site.seabed;
    const ax = x + dx, ay = y + dy;
    if (mt === "chains") items.push({ kind: "chain", name: `Chain C${++cn}`, pts: chainPoints(x, y, zf, ax, ay, bed, M), d: M.d });
    else {
      // elastic line from the fairlead to a short riser chain on the anchor (AS 3962 Cl 4.8.3)
      const riser = 0.15; // share of the run taken by the riser chain, for the drawing only
      const mid = [ax - dx * riser, ay - dy * riser, bed + 0.6];
      items.push({ kind: "line", name: `Line E${++cn}`, pts: [[x, y, zf], mid], d: 50 + 15 * (M.count || 1), riser: [mid, [ax, ay, bed]], chainD: M.chainD || 16, rated: M.Fr, units: M.count });
    }
    const kind = M.anchor?.kind || M.block?.kind || "block";
    items.push({ kind: "anchor", name: `Anchor A${++an}`, x: ax, y: ay, z: bed, side: M.block?.side || 0.5, anchorKind: kind, screw: M.anchor?.screw, mass: M.anchor?.mass });
  };

  /** Mooring points along a run. quaySide: which side (+1/−1, across the run) a quay wall is on, for arms. */
  const addMoorings = (x0, y0, along, len, dir = 1, quaySide = -1) => {
    const n = Math.max(2, Math.ceil(len / spacing) + 1);
    const W = lay.walkW;
    for (let i = 0; i < n; i++) {
      const a = dir * (n === 1 ? len / 2 : 0.5 + (i * (len - 1)) / (n - 1));
      const s = i % 2 ? -1 : 1;
      const x = along === "x" ? x0 + a : x0, y = along === "x" ? y0 : y0 + a;
      if (mt === "chains" || mt === "elastic") {
        const M = r.piles, ang = M.angle || Math.PI / 4, R = M.radius || 10, zf = lv - Tw;
        for (const k of [1, -1]) {
          // two lines per point, crossed in plan, to opposite sides
          const ca = Math.cos(ang) * k * R, sa = Math.sin(ang) * R * k;
          const [dx, dy] = along === "x" ? [ca, sa] : [sa, ca];
          addLine(x, y, zf, dx, dy);
        }
      } else if (mt === "arms") {
        const M = r.piles, La = M.La, th = M.th, psi = M.psi;
        const zA = zw1 - 0.25, hinge = M.hinge;
        const across = quaySide * (W / 2 + 0.1);
        const ex = along === "x" ? x : x + across, ey = along === "x" ? y + across : y;
        const h = La * Math.cos(th), cA = h * Math.cos(psi), aA = h * Math.sin(psi);
        for (const k of [1, -1]) {
          const qx = along === "x" ? ex + k * aA : ex + quaySide * cA, qy = along === "x" ? ey + quaySide * cA : ey + k * aA;
          items.push({ kind: "arm", name: `Arm R${++cn}`, p0: [ex, ey, zA], p1: [qx, qy, hinge], d: M.d, t: M.t });
        }
      } else {
        const P = r.piles, D = P.ps.D, gap = r.guides ? r.guides.gap : 0.05;
        const deep = P.ps.kind === "hpile" ? P.ps.width : D;
        const off = W / 2 + deep / 2 + gap + 0.05;
        const px = along === "x" ? x : x + s * off, py = along === "x" ? y + s * off : y;
        items.push({ kind: "pile", name: `Pile P${++pn}`, x: px, y: py, D, top: P.pileTop, toe: P.toe, bed: r.project.site.seabed, section: P.ps, along, square: P.ps.kind === "concrete" && r.project.piles.concrete?.shape !== "round" });
        if (r.guides) {
          const ga = r.guides.a, w = D + 2 * gap + 0.2;
          const g = along === "x"
            ? { x0: px - w / 2, x1: px + w / 2, y0: s > 0 ? py - ga + D / 2 + gap : py - D / 2 - gap - 0.1, y1: s > 0 ? py + D / 2 + gap + 0.1 : py + ga - D / 2 - gap }
            : { x0: s > 0 ? px - ga + D / 2 + gap : px - D / 2 - gap - 0.1, x1: s > 0 ? px + D / 2 + gap + 0.1 : px + ga - D / 2 - gap, y0: py - w / 2, y1: py + w / 2 };
          items.push({ kind: "guide", name: `Guide G${pn}`, ...g, z0: zw1 - 0.35, z1: zw1 - 0.15, pile: `Pile P${pn}`, shs: r.guides.shs });
        }
      }
    }
    if (mt === "arms") {
      // the quay wall the arms are hinged to, along the run
      const M = r.piles, off = quaySide * (W / 2 + 0.1 + M.plan), lo = dir > 0 ? 0 : -len, hi = dir > 0 ? len : 0;
      const t = 0.6, zTop = Math.max(M.hinge + 1.0, +r.levels.MAX + 0.8 || M.hinge + 1);
      const box = along === "x"
        ? { x0: x0 + lo - 1, x1: x0 + hi + 1, y0: y0 + off + (quaySide > 0 ? 0 : -t), y1: y0 + off + (quaySide > 0 ? t : 0) }
        : { x0: x0 + off + (quaySide > 0 ? 0 : -t), x1: x0 + off + (quaySide > 0 ? t : 0), y0: y0 + lo - 1, y1: y0 + hi + 1 };
      items.push({ kind: "quay", name: `Quay wall Q${++cn}`, ...box, z0: +r.project.site.seabed, z1: zTop });
    }
  };

  /**
   * Fingers, ports or alongside berths along one run. The run starts at (x0, y0) and goes `dir`
   * along `along`; fingers stand across it. perSide berths each side.
   */
  const addBerths = (x0, y0, along, dir, len, perSide, armIndex, cap = Infinity) => {
    const sides = lay.sides === 1 ? [1] : [1, -1];
    const across = along === "x" ? "y" : "x";
    const at = (s, c) => (along === "x" ? [x0 + dir * s, y0 + c] : [x0 + c, y0 + dir * s]); // s along the run, c across it
    const fz0 = lv - Tf, fz1 = fz0 + (fin ? fin.sec.deck : walk.sec.deck);
    const rotAcross = (side) => (along === "x" ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : (side > 0 ? 0 : Math.PI));
    let made = 0;
    for (const side of sides) {
      if (lay.alongside) {
        // boats lie along the walkway edge, a berth length each, bow in the run direction
        const pitch = lay.berthLen, start = (len - perSide * pitch) / 2;
        for (let i = 0; i < perSide && made < cap; i++, made++) {
          const sc = start + (i + 0.5) * pitch, [xc, yc] = at(sc, side * (lay.walkW / 2 + 0.3 + v.beam / 2));
          const rot = along === "x" ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
          items.push({ kind: "boat", name: `Berth B${++bn}`, xc, yc, L: v.L, B: v.beam, z: lv, rot, motor: v.motor !== false, draught: v.hullDraft, arm: armIndex });
        }
        continue;
      }
      const pitch = lay.berthW + lay.fingerW;
      const count = lay.ports ? perSide : perSide + 1;
      const span = lay.ports ? perSide * pitch - lay.berthW : perSide * pitch + lay.fingerW;
      const start = (len - span) / 2 + lay.fingerW / 2;
      for (let i = 0; i < count; i++) {
        const sc = start + i * pitch;
        const ca = side * lay.walkW / 2, cb = side * (lay.walkW / 2 + lay.fingerL);
        const [pa0, pa1] = [at(sc - lay.fingerW / 2, ca), at(sc + lay.fingerW / 2, cb)];
        items.push({
          kind: "finger", name: `${lay.ports ? "Port" : "Finger"} F${++fn}`, along: across,
          x0: Math.min(pa0[0], pa1[0]), x1: Math.max(pa0[0], pa1[0]), y0: Math.min(pa0[1], pa1[1]), y1: Math.max(pa0[1], pa1[1]),
          z0: fz0, z1: fz1, draft: Tf, arm: armIndex, port: !!lay.ports,
        });
        if (lay.ports) {
          if (made < cap) {
            made++;
            const [xc, yc] = at(sc, side * (lay.walkW / 2 + lay.fingerL / 2));
            items.push({ kind: "boat", name: `Port B${++bn}`, xc, yc, L: v.L, B: v.beam, z: fz1 + 0.05, rot: rotAcross(side), jetski: true, draught: 0, arm: armIndex });
          }
        } else if (i < count - 1 && made < cap) {
          made++;
          const [xc, yc] = at(sc + pitch / 2, side * (lay.walkW / 2 + 0.6 + v.L / 2));
          items.push({ kind: "boat", name: `Berth B${++bn}`, xc, yc, L: v.L, B: v.beam, z: lv, rot: rotAcross(side), motor: v.motor, draught: v.hullDraft, arm: armIndex });
        }
      }
    }
  };

  let gy = 0, gx = 0, gdir = [1, 0]; // gangway landing point, and the direction from shore to pontoon
  if (lay.shape === "custom" && lay.runs?.length) {
    lay.runs.forEach((run, k) => {
      const off = k === 0 ? 0 : lay.walkW / 2 + 0.05; // start clear of the corner module
      const len = run.lenM, along = run.along, dir = run.dir;
      const x0 = along === "x" ? run.x0 + dir * off : run.x0, y0 = along === "y" ? run.y0 + dir * off : run.y0;
      addModules(`Run ${k + 1} W`, x0, y0, along, run.modules, lay.walkW, k === 0 ? 0 : -1, dir);
      addBerths(x0, y0, along, dir, len, run.perSide, k);
      addMoorings(x0, y0, along, len, dir, -1);
      if (k === 0) {
        // the gangway comes in at the start of the first run, in the run's direction
        gx = x0; gy = y0; gdir = along === "x" ? [dir, 0] : [0, dir];
      }
    });
  } else {
    // arm offsets across y
    const armY = Array.from({ length: lay.arms }, (_, k) => (k - (lay.arms - 1) / 2) * lay.armSpacing);
    for (let k = 0; k < lay.arms; k++) {
      const y0 = armY[k];
      const landHere = lay.shape === "single" || lay.shape === "T" || lay.shape === "U" ? 0 : -1;
      addModules(lay.arms > 1 ? `Arm ${k + 1} W` : "Walkway W", 0, y0, "x", lay.modules, lay.walkW, k === 0 ? landHere : -1);
      addBerths(0, y0, "x", 1, lay.walkLen, lay.perSide, k, lay.perArm);
      addMoorings(0, y0, "x", lay.walkLen, 1, -1);
    }
    gy = armY[0];
    // spine (comb, L) along y at the landward end, or the head (T, U) at the seaward end
    if (lay.spine) {
      const yStart = lay.shape === "comb" ? -lay.spine.len / 2 : -lay.walkW / 2;
      const xs = -lay.walkW / 2 - 0.05;
      const landIdx = lay.shape === "comb" ? Math.floor(lay.spine.modules / 2) : lay.spine.modules - 1;
      addModules("Spine S", xs, yStart, "y", lay.spine.modules, lay.walkW, landIdx);
      if (mt !== "arms") addMoorings(xs, yStart, "y", lay.spine.len);
      gy = yStart + (landIdx + 0.5) * lay.moduleL; gx = xs - (landing ? landing.B : lay.walkW) / 2;
    } else if (lay.head) {
      const xs = lay.walkLen + lay.walkW / 2 + 0.05;
      addModules("Head H", xs, -lay.head.len / 2, "y", lay.head.modules, lay.walkW);
      if (mt !== "arms") addMoorings(xs, -lay.head.len / 2, "y", lay.head.len);
    }
  }
  // gangway from the shore to the landing, in plan direction gdir
  const g = r.gangway, gl = +r.project.layout.gangwayLanding;
  const run = Math.sqrt(Math.max(0, g.length ** 2 - (gl - zw1) ** 2));
  const [ux, uy] = gdir;
  items.push({ kind: "gangway", name: "Gangway G1", x0: gx - ux * run, x1: gx, y: gy - uy * run, xEnd: gx, yEnd: gy, ux, uy, run, z0: gl, z1: zw1, w: lay.gangwayW, length: g.length });
  // extents
  const xs = items.flatMap((it) => (it.x0 !== undefined ? [it.x0, it.x1] : it.x !== undefined ? [it.x] : it.xc !== undefined ? [it.xc - it.L / 2, it.xc + it.L / 2] : it.p0 ? [it.p0[0], it.p1[0]] : []));
  const ys = items.flatMap((it) => (it.y0 !== undefined ? [it.y0, it.y1] : it.y !== undefined ? [it.y] : it.yc !== undefined ? [it.yc - it.L / 2, it.yc + it.L / 2] : it.p0 ? [it.p0[1], it.p1[1]] : []));
  const ext = { x0: Math.min(...xs) - 2, x1: Math.max(...xs) + 2, y0: Math.min(...ys) - 2, y1: Math.max(...ys) + 2 };
  ext.y = Math.max(-ext.y0, ext.y1);
  return { items, level: lv, seabed: +r.project.site.seabed, extent: ext };
}

/** Points along a chain from the fairlead (x0, y0, z0) to an anchor on the bed, hanging as a catenary at a quarter of the design pull. */
function chainPoints(x0, y0, z0, x1, y1, bed, M) {
  const h = z0 - bed, H = Math.max(0.5, M.gov.H / 4), w = M.w, a = H / w;
  const s = Math.sqrt(h * h + (2 * h * H) / w), xs = a * Math.asinh(s / a);
  const R = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / R, uy = (y1 - y0) / R;
  const pts = [];
  // u: horizontal distance from the touch-down point; the fairlead is at u = xs
  for (let i = 16; i >= 0; i--) {
    const u = (i / 16) * xs, z = bed + a * (Math.cosh(u / a) - 1), d = xs - u;
    pts.push([x0 + ux * d, y0 + uy * d, Math.min(z0, z)]);
  }
  pts.push([x1, y1, bed]);
  return pts;
}
