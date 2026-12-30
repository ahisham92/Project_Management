// IFC4 export of the designed marina arm, for Revit (Insert → Link IFC, or Open IFC).
//
// Every element is a real IFC class with a solid: walkway and finger pontoons as IfcSlab,
// guide piles as IfcPile (with IfcReinforcingBar for precast piles), the gangway member by member
// (IfcMember chords, posts, diagonals and cross beams with hollow profiles, an IfcPlate deck, hinge
// pins and roller axles), framed pontoon stringers and joists as IfcMember, chain padeyes and
// shackles as IfcDiscreteAccessory,
// pile guide frames as IfcMember, module joint rods as IfcMechanicalFastener, deck mesh as
// IfcReinforcingMesh, mooring chains as IfcMember on a swept disk and anchor blocks as
// IfcFooting. Each carries
// the design results it came from in a property set (PT_Design), plus the standard
// Pset_ sets Revit maps to parameters, and MarineTwin's MT_Common so the model can
// be tracked in MarineTwin as built. Units: metres; elevations to Chart Datum.

import { layoutGeometry } from "./geometry.js";

const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
/** A 22-character IFC GlobalId, deterministic from a text so re-exports keep element identity. */
export function guid(text) {
  // FNV-1a 128-bit-ish: four 32-bit lanes
  let h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x7f4a7c15];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h = h.map((v, k) => Math.imul(v ^ (c + k * 31), 16777619 + k * 2) >>> 0);
  }
  const bits = h.map((v) => v.toString(2).padStart(32, "0")).join(""); // 128 bits
  // IFC compressed GUID: the first character carries 2 bits, the other 21 carry 6 each
  let out = CHARS[parseInt(bits.slice(0, 2), 2)];
  for (let i = 0; i < 21; i++) out += CHARS[parseInt(bits.slice(2 + i * 6, 8 + i * 6), 2)];
  return out;
}

const s = (t) => `'${String(t ?? "").replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/[^\x20-\x7e]/g, (ch) => `\\X2\\${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}\\X0\\`)}'`;
const fmt = (v) => (Number.isFinite(+v) ? Math.round(+v) : "");
const n = (v) => { const x = Number(v); if (!Number.isFinite(x)) return "0."; const t = (+x.toFixed(6)).toString(); return t.includes(".") || t.includes("e") ? t : t + "."; };

export function exportIFC(r, { author = "", now = new Date() } = {}) {
  const lines = [];
  let id = 0;
  const add = (txt) => { id++; lines.push(`#${id}=${txt};`); return `#${id}`; };
  const p = r.project, geo = layoutGeometry(r, "HAT");
  const pname = p.name || "Pontoon";

  // --- context, units, project
  const origin = add("IFCCARTESIANPOINT((0.,0.,0.))");
  const zAxis = add("IFCDIRECTION((0.,0.,1.))"), xAxis = add("IFCDIRECTION((1.,0.,0.))");
  const world = add(`IFCAXIS2PLACEMENT3D(${origin},${zAxis},${xAxis})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},$)`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const uLen = add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)");
  const uArea = add("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)");
  const uVol = add("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)");
  const uAng = add("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)");
  const uForce = add("IFCSIUNIT(*,.FORCEUNIT.,.KILO.,.NEWTON.)");
  const units = add(`IFCUNITASSIGNMENT((${uLen},${uArea},${uVol},${uAng},${uForce}))`);
  const person = add(`IFCPERSON($,${s(author || "Engineer")},$,$,$,$,$,$)`);
  const org = add(`IFCORGANIZATION($,'AHM',$,$,$)`);
  const po = add(`IFCPERSONANDORGANIZATION(${person},${org},$)`);
  const appOrg = add(`IFCORGANIZATION($,'AHM Pontoon',$,$,$)`);
  const app = add(`IFCAPPLICATION(${appOrg},'1.0','Pontoon','Pontoon')`);
  const own = add(`IFCOWNERHISTORY(${po},${app},$,.ADDED.,$,$,$,${Math.floor(now.getTime() / 1000)})`);
  const project = add(`IFCPROJECT(${s(guid("project:" + pname))},${own},${s(pname)},'Floating pontoon designed to AS 3962',$,$,$,(${ctx}),${units})`);
  // --- spatial structure: site, the marina as a building, one level at Chart Datum
  const sitePl = add(`IFCLOCALPLACEMENT($,${world})`);
  const site = add(`IFCSITE(${s(guid("site:" + pname))},${own},'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,0.,$,$)`);
  const bldPl = add(`IFCLOCALPLACEMENT(${sitePl},${world})`);
  const bld = add(`IFCBUILDING(${s(guid("bld:" + pname))},${own},${s(pname)},'Marina arm',$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  const stPl = add(`IFCLOCALPLACEMENT(${bldPl},${world})`);
  const storey = add(`IFCBUILDINGSTOREY(${s(guid("lvl:" + pname))},${own},'Chart Datum',$,$,${stPl},$,$,.ELEMENT.,0.)`);
  add(`IFCRELAGGREGATES(${s(guid("agg1:" + pname))},${own},$,$,${project},(${site}))`);
  add(`IFCRELAGGREGATES(${s(guid("agg2:" + pname))},${own},$,$,${site},(${bld}))`);
  add(`IFCRELAGGREGATES(${s(guid("agg3:" + pname))},${own},$,$,${bld},(${storey}))`);

  // --- materials
  const mats = {};
  const material = (name) => (mats[name] ||= add(`IFCMATERIAL(${s(name)},$,$)`));

  const placement = (x, y, z) => {
    const pt = add(`IFCCARTESIANPOINT((${n(x)},${n(y)},${n(z)}))`);
    return add(`IFCLOCALPLACEMENT(${stPl},${add(`IFCAXIS2PLACEMENT3D(${pt},$,$)`)})`);
  };
  const extrude = (profile, depth, dir = zAxis) => {
    const solid = add(`IFCEXTRUDEDAREASOLID(${profile},${add(`IFCAXIS2PLACEMENT3D(${origin},$,$)`)},${dir},${n(depth)})`);
    const rep = add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`);
    return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
  };
  const rectProfile = (name, xd, yd) => {
    const c = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},$)`);
    return add(`IFCRECTANGLEPROFILEDEF(.AREA.,${s(name)},${c},${n(xd)},${n(yd)})`);
  };
  const props = (owner, setName, entries) => {
    const ps = entries.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => {
      const val = typeof v === "number" ? `IFCREAL(${n(v)})` : typeof v === "boolean" ? `IFCBOOLEAN(${v ? ".T." : ".F."})` : `IFCLABEL(${s(v)})`;
      return add(`IFCPROPERTYSINGLEVALUE(${s(k)},$,${val},$)`);
    });
    if (!ps.length) return;
    const set = add(`IFCPROPERTYSET(${s(guid(`${setName}:${owner.key}`))},${own},${s(setName)},$,(${ps.join(",")}))`);
    add(`IFCRELDEFINESBYPROPERTIES(${s(guid(`rel:${setName}:${owner.key}`))},${own},$,$,(${owner.ref}),${set})`);
  };
  const contained = [], byMat = {};
  const element = (cls, key, name, desc, pl, shape, tail, matName) => {
    const ref = add(`${cls}(${s(guid(key))},${own},${s(name)},${s(desc)},$,${pl},${shape},${s(name)}${tail})`);
    contained.push(ref);
    (byMat[matName] ||= []).push(ref);
    return { ref, key };
  };

  const sweptDisk = (pts, radius) => {
    const ptRefs = pts.map(([x, y, z]) => add(`IFCCARTESIANPOINT((${n(x)},${n(y)},${n(z)}))`));
    const poly = add(`IFCPOLYLINE((${ptRefs.join(",")}))`);
    const solid = add(`IFCSWEPTDISKSOLID(${poly},${n(radius)},$,$,$)`);
    const rep = add(`IFCSHAPEREPRESENTATION(${body},'Body','AdvancedSweptSolid',(${solid}))`);
    return add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
  };
  /** A straight member from p0 to p1 (world, m) with a profile in its cross-section plane. */
  const along = (p0, p1, prof) => {
    const v = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], len = Math.hypot(...v), u = v.map((c) => c / len);
    const ref = Math.abs(u[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    // ref direction perpendicular to the axis (Gram–Schmidt)
    const dot = ref[0] * u[0] + ref[1] * u[1] + ref[2] * u[2], r = ref.map((c, i) => c - dot * u[i]), rl = Math.hypot(...r);
    const pt = add(`IFCCARTESIANPOINT((${n(p0[0])},${n(p0[1])},${n(p0[2])}))`);
    const ax = add(`IFCAXIS2PLACEMENT3D(${pt},${add(`IFCDIRECTION((${n(u[0])},${n(u[1])},${n(u[2])}))`)},${add(`IFCDIRECTION((${n(r[0] / rl)},${n(r[1] / rl)},${n(r[2] / rl)}))`)})`);
    return { pl: add(`IFCLOCALPLACEMENT(${stPl},${ax})`), shape: extrude(prof, len), len };
  };
  const hollow = (name, h, b, t) => {
    const c = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},$)`);
    return add(`IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,${s(name)},${c},${n(b / 1000)},${n(h / 1000)},${n(t / 1000)},$,$)`);
  };
  const solidRect = (name, h, b) => rectProfile(name, b / 1000, h / 1000);
  const worldPl = () => add(`IFCLOCALPLACEMENT(${stPl},${add(`IFCAXIS2PLACEMENT3D(${origin},$,$)`)})`);
  const fb = r.floats, ps = r.piles.ps || {};
  const conn = r.connections;
  const govRatio = (group) => Math.max(0, ...r.checks.filter((c) => c.group === group && c.ratio !== null && Number.isFinite(c.ratio)).map((c) => c.ratio));
  const pontoonMat = { concrete: "Concrete, reinforced, EPS core", attenuator: "Concrete, reinforced, EPS core", framed: `${p.section.frame || "aluminium"} frame on HDPE floats`, modular: "HDPE modular cubes", steel: (p.section.form || "box") === "tubes" ? "Steel tubes AS/NZS 1163 C350L0, frame and deck" : "Steel plate AS/NZS 3678 grade 250, welded box" }[p.type];

  for (const it of geo.items) {
    if (it.kind === "walkway" || it.kind === "finger") {
      const L = it.x1 - it.x0, W = it.y1 - it.y0, H = it.z1 - it.z0;
      const pl = placement((it.x0 + it.x1) / 2, (it.y0 + it.y1) / 2, it.z0);
      const desc = it.kind === "finger" ? "Floating finger pontoon" : it.landingKind ? `Gangway landing pontoon${it.landingKind !== p.type ? " (concrete)" : ""}` : "Floating walkway pontoon";
      const e = element("IFCSLAB", `${it.kind}:${it.name}:${pname}`, it.name, desc, pl, extrude(rectProfile(it.name, L, W), H), ",.FLOOR.", it.landingKind === "concrete" && p.type !== "concrete" ? "Concrete, reinforced, EPS core" : pontoonMat);
      const f = it.kind === "walkway" ? fb.walkway : fb.finger;
      props(e, "Pset_SlabCommon", [["Reference", it.name], ["IsExternal", true], ["LoadBearing", true]]);
      props(e, "PT_Design", [
        ["PT_Type", r.kindName], ["PT_Length", L], ["PT_Width", W], ["PT_Depth", H], ["PT_DeadLoad_kN_per_m", f.sec.w],
        ["PT_DraftDead_m", f.ini.T], ["PT_FreeboardDead_m", f.freeboardDL], ["PT_GM_m", f.GM], ["PT_TiltStability_deg", f.tilt],
        ["PT_DesignRatio", govRatio(f.name)], ["PT_Standard", "AS 3962; AS/NZS 1170; AS 3600"], ["PT_WaterLevel", "HAT + SLR"],
      ]);
      // deck mesh of a concrete pontoon, and the joint rods at the module's far end
      if ((p.type === "concrete" || p.type === "attenuator" || it.landingKind === "concrete") && (it.kind === "walkway" || p.type !== "framed")) {
        const cov = (+p.section.meshCover || 30) / 1000;
        const plm = placement((it.x0 + it.x1) / 2, (it.y0 + it.y1) / 2, it.z1 - cov - 0.008);
        const mesh = add(`IFCREINFORCINGMESH(${s(guid(`mesh:${it.name}:${pname}`))},${own},${s(`Mesh ${it.name}`)},'Deck mesh, top',$,${plm},${extrude(rectProfile("mesh", L - 2 * cov, W - 2 * cov), 0.016)},${s(`SL${Math.round((+p.section.mesh || 252) / 10) * 10 >= 250 ? "82" : "72"}`)},$,$,$,$,$,$,$,$,$,.NOTDEFINED.)`);
        contained.push(mesh); (byMat["Reinforcing mesh, galvanised"] ||= []).push(mesh);
        props({ ref: mesh, key: `mesh:${it.name}` }, "PT_Design", [["PT_MeshArea_mm2_per_m", +p.section.mesh || 252], ["PT_Cover_mm", +p.section.meshCover || 30], ["PT_Standard", "AS/NZS 4671; AS 3600"]]);
      }
      if (conn && it.kind === "walkway") {
        const j = conn.joint, along = it.along === "y";
        for (let k = 0; k < 2 * j.perSide; k++) {
          const side = k < j.perSide ? -1 : 1, idx = k % j.perSide;
          const off = side * (j.z / 2 - idx * 0.15);
          const x = along ? (it.x0 + it.x1) / 2 + off : it.x1, y = along ? it.y1 : (it.y0 + it.y1) / 2 + off;
          const c2 = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},$)`);
          const prof = add(`IFCCIRCLEPROFILEDEF(.AREA.,'Rod',${c2},${n(j.rod.d / 2000)})`);
          const dir = along ? add("IFCDIRECTION((0.,1.,0.))") : xAxis;
          const plr = placement(along ? x : x - 0.3, along ? y - 0.3 : y, it.z0 + (it.z1 - it.z0) * 0.6);
          const rod = add(`IFCMECHANICALFASTENER(${s(guid(`rod:${it.name}:${k}:${pname}`))},${own},${s(`Joint rod ${it.name}-${k + 1}`)},${s(`M${j.rod.d} ${j.rod.name}`)},$,${plr},${extrude(prof, 0.65, dir)},$,${n(j.rod.d / 1000)},0.65,.THREADEDROD.)`);
          contained.push(rod); (byMat[j.rod.name] ||= []).push(rod);
        }
      }
      const fr = r.frames && (it.kind === "walkway" ? r.frames.walkway : r.frames.finger);
      if (fr && !it.landingKind) {
        // the frame: two stringers along the element and joists across it, at the top of the floats
        const alongY = it.kind === "finger" || it.along === "y", [sh, sb, st] = fr.stringer, zc = it.z0 + f.sec.parts.fh + sh / 2000;
        const len = alongY ? it.y1 - it.y0 : it.x1 - it.x0, wid = alongY ? it.x1 - it.x0 : it.y1 - it.y0;
        const P = (a, c) => (alongY ? [it.x0 + c, it.y0 + a, zc] : [it.x0 + a, it.y0 + c, zc]);
        const matF = { aluminium: "Aluminium 6061-T6", steel: "Steel C350L0, hot-dip galvanised", timber: `Timber ${p.section.timberGrade || "F17"}` }[fr.frame];
        const profS = st === undefined ? solidRect(fr.stringerDesc, sh, sb) : hollow(fr.stringerDesc, sh, sb, st);
        [sb / 2000, wid - sb / 2000].forEach((c, k) => {
          const g = along(P(0, c), P(len, c), profS);
          const m = element("IFCMEMBER", `stringer:${it.name}:${k}:${pname}`, `${it.name} stringer ${k + 1}`, fr.stringerDesc, g.pl, g.shape, ",.MEMBER.", matF);
          props(m, "PT_Design", [["PT_Section", fr.stringerDesc], ["PT_DesignMoment_kNm", fr.Ms], ["PT_Joints", fr.joined], ["PT_Standard", { aluminium: "AS/NZS 1664.1", steel: "AS 4100", timber: "AS 1720.1" }[fr.frame]]]);
        });
        const [jh, jb, jt] = fr.joist, profJ = jt === undefined ? solidRect(fr.joistDesc, jh, jb) : hollow(fr.joistDesc, jh, jb, jt);
        const nj = Math.max(2, Math.floor(len / fr.spacing) + 1);
        for (let k = 0; k < nj; k++) {
          const a0 = Math.min(len - jb / 2000, Math.max(jb / 2000, (k * len) / (nj - 1)));
          const g = along(P(a0, sb / 1000), P(a0, wid - sb / 1000), profJ);
          element("IFCMEMBER", `joist:${it.name}:${k}:${pname}`, `${it.name} joist ${k + 1}`, fr.joistDesc, g.pl, g.shape, ",.MEMBER.", matF);
        }
      }
      props(e, "MT_Common", [["MT_Kind", "pontoon"], ["MT_Material", p.type === "framed" ? "aluminium" : p.type === "modular" ? "hdpe" : p.type === "steel" ? "steel" : "concrete"], ["MT_Zone", "splash"], ["MT_DesignUR", govRatio(f.name)]]);
    } else if (it.kind === "pile") {
      const len = it.top - it.toe, pl = placement(it.x, it.y, it.toe);
      const c = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},$)`);
      let prof, matName;
      if (ps.kind === "hpile") {
        const g = ps.h.s, rot = it.along === "y" ? add("IFCDIRECTION((0.,1.))") : add("IFCDIRECTION((1.,0.))"); // flanges along the run
        const c3 = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},${rot})`);
        prof = add(`IFCISHAPEPROFILEDEF(.AREA.,${s(ps.desc)},${c3},${n(g.bf / 1000)},${n(g.d / 1000)},${n(g.tw / 1000)},${n(g.tf / 1000)},${n((g.r1 || 0) / 1000)},$,$)`);
        matName = "Steel AS/NZS 3679.1 grade 300";
      } else if (ps.kind === "cfst") { prof = add(`IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,${s(ps.desc)},${c},${n(ps.D / 2)},${n(+(p.piles.cfst?.t || 12.7) / 1000)})`); matName = `Steel tube ${p.piles.cfst?.grade || "G350"}, concrete-filled f'c ${p.piles.cfst?.fc || 40} MPa`; }
      else if (ps.kind === "frp") { prof = ps.fill ? add(`IFCCIRCLEPROFILEDEF(.AREA.,${s(ps.desc)},${c},${n(ps.D / 2)})`) : add(`IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,${s(ps.desc)},${c},${n(ps.D / 2)},${n(+(p.piles.frp?.t || 12.7) / 1000)})`); matName = `Glass fibre reinforced polymer${ps.fill ? ", concrete-filled" : ""}`; }
      else if (ps.kind === "steel") { prof = add(`IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,${s(ps.desc)},${c},${n(ps.D / 2)},${n(+p.piles.t / 1000)})`); matName = "Steel, " + (p.piles.grade || ""); }
      else if (ps.kind === "concrete" && p.piles.concrete.shape !== "round") { prof = add(`IFCRECTANGLEPROFILEDEF(.AREA.,${s(ps.desc)},${c},${n(ps.D)},${n(ps.D)})`); matName = `Concrete f'c ${p.piles.concrete.fc} MPa`; }
      else { prof = add(`IFCCIRCLEPROFILEDEF(.AREA.,${s(ps.desc)},${c},${n(ps.D / 2)})`); matName = ps.kind === "timber" ? `Timber ${p.piles.timber.grade}` : `Concrete f'c ${p.piles.concrete.fc} MPa`; }
      const e = element("IFCPILE", `pile:${it.name}:${pname}`, it.name, "Pontoon guide pile", pl, extrude(prof, len), ",.DRIVEN.,.NOTDEFINED.", matName);
      props(e, "Pset_PileCommon", [["Reference", it.name]]);
      props(e, "PT_Design", [
        ["PT_Section", ps.desc], ["PT_ScouredBed_mCD", r.piles.ground], ["PT_RockSocket_m", r.piles.socket || undefined], ["PT_TopLevel_mCD", it.top], ["PT_ToeLevel_mCD", it.toe], ["PT_SeabedLevel_mCD", it.bed],
        ["PT_Embedment_m", r.piles.Lreq], ["PT_DesignMoment_kNm", r.piles.gov.Mmax], ["PT_MomentCapacity_kNm", ps.phiM],
        ["PT_DesignLateral_kN", r.piles.govGeo.H], ["PT_LateralResistance_kN", r.piles.govGeo.brom.Hu], ["PT_PhiG", r.piles.phiG],
        ["PT_CorrosionLoss_mm", ps.loss], ["PT_DesignRatio", govRatio("Piles")], ["PT_Standard", "AS 2159; AS 4100 / AS 3600 / AS 1720.1; AS 3962"],
      ]);
      if (ps.kind === "concrete") {
        const c = p.piles.concrete, nb = +c.bars, db = +c.db / 1000, cov = (+c.cover + 12) / 1000 + db / 2;
        const round = c.shape === "round", b = +c.b / 1000;
        for (let k = 0; k < nb; k++) {
          let bx, by;
          if (round) { const a = (2 * Math.PI * k) / nb, R = b / 2 - cov; bx = R * Math.cos(a); by = R * Math.sin(a); }
          else { const per = Math.max(1, Math.round(nb / 4)), side = Math.floor(k / per) % 4, t = per > 1 ? (k % per) / per : 0, h = b / 2 - cov; const pos = -h + t * 2 * h; [bx, by] = [[pos, -h], [h, pos], [-pos, h], [-h, -pos]][side]; }
          const bar = add(`IFCREINFORCINGBAR(${s(guid(`bar:${it.name}:${k}:${pname}`))},${own},${s(`${it.name} N${c.db} bar ${k + 1}`)},'Longitudinal',$,${worldPl()},${sweptDisk([[it.x + bx, it.y + by, it.toe + 0.05], [it.x + bx, it.y + by, it.top - 0.05]], db / 2)},$,'D500N',${n(db)},${n(Math.PI * db * db / 4)},${n(len - 0.1)},.MAIN.,.TEXTURED.)`);
          contained.push(bar); (byMat["Reinforcing steel D500N"] ||= []).push(bar);
        }
      }
      props(e, "MT_Common", [["MT_Kind", "pile"], ["MT_Material", ps.kind], ["MT_Zone", "splash"], ["MT_WallThickness", ps.kind === "steel" ? +p.piles.t : ps.kind === "cfst" ? +(p.piles.cfst?.t || 12.7) : undefined], ["MT_DesignUR", govRatio("Piles")]]);
    } else if (it.kind === "guide") {
      const L = it.x1 - it.x0, W = it.y1 - it.y0;
      const pl = placement((it.x0 + it.x1) / 2, (it.y0 + it.y1) / 2, it.z0);
      const e = element("IFCMEMBER", `guide:${it.name}:${pname}`, it.name, `Pile guide frame, SHS ${it.shs.b} × ${it.shs.t} C350L0 HDG, UHMWPE rollers`, pl, extrude(rectProfile(it.name, L, W), it.z1 - it.z0), ",.MEMBER.", "Steel C350L0, hot-dip galvanised");
      props(e, "PT_Design", [["PT_Pile", it.pile], ["PT_Section", `SHS ${it.shs.b} x ${it.shs.t}`], ["PT_GuideForce_kN", r.guides.H], ["PT_ArmMoment_kNm", r.guides.M], ["PT_RollerClearance_mm", r.guides.gap * 1000], ["PT_Standard", "AS 4100"]]);
    } else if (it.kind === "chain") {
      const e = element("IFCMEMBER", `chain:${it.name}:${pname}`, it.name, `Mooring chain Ø${it.d} studless R3`, worldPl(), sweptDisk(it.pts, it.d / 1000), ",.MEMBER.", "Steel chain grade R3");
      props(e, "PT_Design", [["PT_ChainDiameter_mm", it.d], ["PT_Length_m", r.piles.chainLen], ["PT_DesignTension_kN", r.piles.gov.T], ["PT_MBL_kN", r.piles.mbl], ["PT_Standard", "DNV-OS-E302; AS 3962"]]);
      const F = r.piles.fittings;
      if (F) {
        const [fx0, fy0, fz0] = it.pts[0], t = F.padeye.t / 1000, Rr = F.padeye.R / 1000;
        const pe = element("IFCDISCRETEACCESSORY", `padeye:${it.name}:${pname}`, `Padeye ${it.name.replace("Chain ", "")}`, `Padeye ${F.padeye.t} mm G350 HDG on a base plate, 4 × M${F.padeye.rods.d}`, placement(fx0 - Rr, fy0 - t / 2, fz0 - 2 * Rr), extrude(rectProfile("Padeye", 2 * Rr, t), 2 * Rr), ",.BRACKET.", "Steel G350, hot-dip galvanised");
        props(pe, "PT_Design", [["PT_DesignTension_kN", F.T], ["PT_PlateThickness_mm", F.padeye.t], ["PT_HoleDiameter_mm", F.padeye.dh], ["PT_Weld_mm", F.padeye.weld.leg], ["PT_Nib_mm", F.nib?.t], ["PT_Standard", "AS 4100; AS 3600"]]);
        const c2 = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},$)`);
        const sh = add(`IFCDISCRETEACCESSORY(${s(guid(`shackle:${it.name}:${pname}`))},${own},${s(`Shackle ${it.name.replace("Chain ", "")}`)},${s(`Bow shackle WLL ${F.shackle.wll} t, pin Ø${F.shackle.pin}`)},'Shackle',${placement(fx0, fy0, fz0 - 2 * Rr - 0.05)},${extrude(add(`IFCCIRCLEPROFILEDEF(.AREA.,'Shackle',${c2},${n(F.shackle.body / 2000)})`), F.shackle.width / 1000 * 1.6)},$,.USERDEFINED.)`);
        contained.push(sh); (byMat["Alloy steel, galvanised (shackle)"] ||= []).push(sh);
        props({ ref: sh, key: `shackle:${it.name}` }, "PT_Design", [["PT_WLL_t", F.shackle.wll], ["PT_MBS_kN", F.shackle.mbs], ["PT_PinDiameter_mm", F.shackle.pin]]);
      }
    } else if (it.kind === "anchor") {
      const sd = it.side, A = r.piles.anchor || {};
      if (it.anchorKind === "screw" && A.screw) {
        const c2 = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},$)`);
        const sh = A.shaft || { d: 89, t: 6 }, depth = A.screw.z1 || 3;
        const e = element("IFCPILE", `anchor:${it.name}:${pname}`, it.name, `Screw anchor, ${A.screw.count || 1} × Ø${Math.round((A.screw.Dh || 0.4) * 1000)} helix on CHS ${sh.d} × ${sh.t}`, placement(it.x, it.y, it.z - depth), extrude(add(`IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,'Screw anchor shaft',${c2},${n(sh.d / 2000)},${n(sh.t / 1000)})`), depth + 0.3), ",.DRIVEN.,.NOTDEFINED.", "Steel C350L0, hot-dip galvanised");
        props(e, "PT_Design", [["PT_Depth_m", depth], ["PT_HelixDiameter_m", A.screw.Dh], ["PT_Helices", A.screw.count], ["PT_HoldingCapacity_kN", A.screw.Rd], ["PT_Standard", "Individual bearing method; AS 2159 φg"]]);
      } else if (it.anchorKind === "drag") {
        const e = element("IFCDISCRETEACCESSORY", `anchor:${it.name}:${pname}`, it.name, `Drag embedment anchor ${fmt(A.mass)} kg`, placement(it.x, it.y, it.z), extrude(rectProfile(it.name, sd, sd * 0.7), 0.1), ",.USERDEFINED.", "Cast steel");
        props(e, "PT_Design", [["PT_Mass_kg", A.mass], ["PT_Standard", "NAVFAC DM-26.6 holding efficiency"]]);
      } else {
        const e = element("IFCFOOTING", `anchor:${it.name}:${pname}`, it.name, "Concrete anchor block", placement(it.x, it.y, it.z), extrude(rectProfile(it.name, sd, sd), sd), ",.PAD_FOOTING.", "Concrete N32");
        props(e, "PT_Design", [["PT_Side_m", sd], ["PT_SubmergedWeight_kN", r.piles.block.Wsub], ["PT_Friction", r.piles.block.mu]]);
      }
    } else if (it.kind === "line") {
      const M = r.piles;
      const e = element("IFCMEMBER", `line:${it.name}:${pname}`, it.name, `Elastic mooring line, ${M.count} × ${M.F} kN rated units in parallel`, worldPl(), sweptDisk(it.pts, it.d / 2000), ",.MEMBER.", "Elastomer mooring line");
      props(e, "PT_Design", [["PT_RatedLoad_kN", M.Fr], ["PT_Units", M.count], ["PT_Stiffness_kN_per_m", M.k], ["PT_Length_m", M.Le], ["PT_DesignTension_kN", M.gov?.T], ["PT_Standard", "AS 3962 Cl 4.8.3; supplier rating"]]);
      element("IFCMEMBER", `riser:${it.name}:${pname}`, `${it.name} riser chain`, `Riser chain Ø${it.chainD} studless`, worldPl(), sweptDisk(it.riser, it.chainD / 1000), ",.MEMBER.", "Steel chain grade R3");
    } else if (it.kind === "arm") {
      const M = r.piles, c2 = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},$)`);
      const g = along(it.p0, it.p1, add(`IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,${s(`CHS ${M.d} x ${M.t}`)},${c2},${n(M.d / 2000)},${n(M.t / 1000)})`));
      const e = element("IFCMEMBER", `arm:${it.name}:${pname}`, it.name, `Mooring arm CHS ${M.d} × ${M.t} C350L0 HDG, pinned both ends`, g.pl, g.shape, ",.STRUT.", "Steel C350L0, hot-dip galvanised");
      props(e, "PT_Design", [["PT_Length_m", M.La], ["PT_Section", `CHS ${M.d} x ${M.t}`], ["PT_DesignAxial_kN", M.gov?.N], ["PT_HingeLevel_mCD", M.hinge], ["PT_PinDiameter_mm", M.pin?.d], ["PT_Standard", "AS 4100 Cl 6, 8; AS 3962 Cl 4.8"]]);
    } else if (it.kind === "quay") {
      const e = element("IFCWALL", `quay:${it.name}:${pname}`, it.name, "Existing quay wall (arm hinges anchored to it; by others)", placement((it.x0 + it.x1) / 2, (it.y0 + it.y1) / 2, it.z0), extrude(rectProfile(it.name, it.x1 - it.x0, it.y1 - it.y0), it.z1 - it.z0), ",.NOTDEFINED.", "Concrete, existing");
      props(e, "Pset_WallCommon", [["Reference", it.name], ["IsExternal", true], ["LoadBearing", true]]);
    } else if (it.kind === "gangway") {
      const run = it.run ?? it.x1 - it.x0, rise = it.z1 - it.z0, len = Math.hypot(run, rise);
      const ux = it.ux ?? 1, uy = it.uy || 0, y0 = it.y || 0;
      const gd = r.gangwayDesign;
      const u = [run / len, 0, rise / len], nrm = [-rise / len, 0, run / len];
      // xl along the gangway, zl normal to it, y across it; the plan direction (ux, uy) points from the shore to the pontoon
      const at = (xl, zl, y) => { const h = u[0] * xl + nrm[0] * zl; return [it.x0 + ux * h - uy * y, y0 + uy * h + ux * y, it.z0 + u[2] * xl + nrm[2] * zl]; };
      const matG = gd?.alu ? `Aluminium ${gd.alloy || "6061-T6"}` : "Steel C350L0, hot-dip galvanised";
      const gProps = [["PT_Length_m", len], ["PT_ClearWidth_m", it.w], ["PT_SlopeAtLAT", `1:${(1 / r.gangway.slope).toFixed(2)}`], ["PT_Chords", gd?.desc], ["PT_TrussDepth_m", gd?.h], ["PT_Panels", gd?.n], ["PT_ChordForce_kN", gd?.Nchord], ["PT_LiveDeflection_mm", gd ? gd.dLive * 1000 : undefined], ["PT_Frequency_Hz", gd?.f1], ["PT_Joints", gd ? (gd.alu ? (gd.welded ? "welded (HAZ design)" : "bolted") : "welded steel") : undefined], ["PT_Standard", "AS 3962 Cl 3.6, 4.5; AS/NZS 1664.1 / AS 4100; AS/NZS 1170.1"]];
      if (gd?.type === "beam") {
        // beam gangway: two RHS stringers, posts and a handrail each side, cross beams and the deck
        const sc = len / gd.L, yc = gd.w / 2, [sh] = gd.sel.stringer, rail = gd.beam.rail;
        const profs = {}, prof = (sec) => (profs[sec.join("x")] ||= hollow(`${sec[0]}x${sec[1]}x${sec[2]}`, ...sec));
        const row = (role) => gd.members.find((m) => m.role === role);
        [-1, 1].forEach((side, si) => {
          const st = along(at(0, -0.04 - sh / 2000, side * yc), at(len, -0.04 - sh / 2000, side * yc), prof(gd.sel.stringer));
          const e = element("IFCBEAM", `gwstr:${si}:${pname}`, `${it.name} ${si ? "R" : "L"} stringer`, row("Stringers").desc, st.pl, st.shape, ",.BEAM.", matG);
          props(e, "PT_Design", [["PT_Section", row("Stringers").desc], ["PT_DesignRatio", row("Stringers").u], ["PT_Role", "Stringer"]]);
          const hr = along(at(0, rail, side * yc), at(len, rail, side * yc), prof([50, 50, 3]));
          element("IFCRAILING", `gwrail:${si}:${pname}`, `${it.name} ${si ? "R" : "L"} handrail`, "Handrail 50 × 50 × 3", hr.pl, hr.shape, ",.HANDRAIL.", matG);
          for (let i = 0; i <= gd.n; i++) {
            const pg = along(at(i * gd.a * sc, -0.04, side * yc), at(i * gd.a * sc, rail, side * yc), prof(gd.sel.post));
            element("IFCMEMBER", `gwpost:${si}:${i}:${pname}`, `${it.name} ${si ? "R" : "L"} post ${i + 1}`, row("Posts").desc, pg.pl, pg.shape, ",.POST.", matG);
          }
        });
        for (let i = 0; i <= gd.n; i++) {
          const zb = -0.04 - gd.sel.beam[0] / 2000;
          const g = along(at(i * gd.a * sc, zb, -yc), at(i * gd.a * sc, zb, yc), prof(gd.sel.beam));
          element("IFCMEMBER", `gwbeam:${i}:${pname}`, `${it.name} cross beam ${i + 1}`, row("Cross beams").desc, g.pl, g.shape, ",.MEMBER.", matG);
        }
        const dk = along(at(0, -0.02 - gd.plank.d / 2000, 0), at(len, -0.02 - gd.plank.d / 2000, 0), rectProfile("Deck", gd.plank.d / 1000, gd.w - 0.1));
        const e = element("IFCPLATE", `gwdeck:${pname}`, `${it.name} deck`, `Extruded aluminium planks ${gd.plank.d} mm`, dk.pl, dk.shape, ",.SHEET.", matG);
        props(e, "PT_Design", [...gProps.filter(([k]) => !["PT_TrussDepth_m", "PT_ChordForce_kN"].includes(k)), ["PT_Type", "Beam gangway"]]);
      } else if (!gd?.truss) {
        const dir = add(`IFCDIRECTION((${n((ux * run) / len)},${n((uy * run) / len)},${n(rise / len)}))`);
        const e = element("IFCBEAM", `gangway:${it.name}:${pname}`, it.name, "Gangway (truss)", placement(it.x0, it.y || 0, it.z0), extrude(rectProfile("Gangway", 0.15, it.w), len, dir), ",.BEAM.", matG);
        props(e, "PT_Design", gProps);
      } else {
        const sc = len / gd.L, yc = gd.w / 2;
        const secOf = (grp) => gd.sel[grp === "top" || grp === "bottom" ? "chord" : grp === "post" ? "post" : "diag"];
        const profs = {};
        const prof = (sec) => (profs[sec.join("x")] ||= hollow(`${sec[0]}x${sec[1]}x${sec[2]}`, ...sec));
        const roleName = { top: "Top chord", bottom: "Bottom chord", post: "Post", diagonal: "Diagonal" };
        const row = (grp) => gd.members.find((m) => m.role.toLowerCase().startsWith(grp === "top" ? "top" : grp === "bottom" ? "bottom" : grp === "post" ? "posts" : "diag"));
        [-1, 1].forEach((side, si) => gd.truss.mem.forEach((m, k) => {
          const [xi, zi] = gd.truss.nodes[m.i], [xj, zj] = gd.truss.nodes[m.j];
          const g = along(at(xi * sc, zi, side * yc), at(xj * sc, zj, side * yc), prof(secOf(m.g)));
          const e = element("IFCMEMBER", `gw:${si}:${k}:${pname}`, `${it.name} ${si ? "R" : "L"} ${roleName[m.g]} ${k + 1}`, row(m.g)?.desc || "", g.pl, g.shape, m.g === "top" || m.g === "bottom" ? ",.CHORD." : m.g === "post" ? ",.POST." : ",.BRACE.", matG);
          props(e, "PT_Design", [["PT_Section", row(m.g)?.desc], ["PT_DesignRatio", row(m.g)?.u], ["PT_Role", roleName[m.g]]]);
        }));
        for (let i = 0; i <= gd.n; i++) {
          const zb = -0.04 - gd.sel.beam[0] / 2000;
          const g = along(at(i * gd.a * sc, zb, -yc), at(i * gd.a * sc, zb, yc), prof(gd.sel.beam));
          element("IFCMEMBER", `gwbeam:${i}:${pname}`, `${it.name} cross beam ${i + 1}`, gd.members[4].desc, g.pl, g.shape, ",.MEMBER.", matG);
        }
        // deck as one plate on the cross beams
        const dk = along(at(0, -0.02 - gd.plank.d / 2000, 0), at(len, -0.02 - gd.plank.d / 2000, 0), rectProfile("Deck", gd.plank.d / 1000, gd.w - 0.1));
        const e = element("IFCPLATE", `gwdeck:${pname}`, `${it.name} deck`, `Extruded aluminium planks ${gd.plank.d} mm`, dk.pl, dk.shape, ",.SHEET.", matG);
        props(e, "PT_Design", gProps);
        // hinge pins at the shore end, roller axles at the pontoon end
        [-1, 1].forEach((side, si) => {
          for (const [key, x, d, nm] of [["hinge", 0, gd.hinge.pin.d, "Hinge pin"], ["roller", len, gd.rollers.axle.d, "Roller axle"]]) {
            const c2 = add(`IFCAXIS2PLACEMENT2D(${add("IFCCARTESIANPOINT((0.,0.))")},$)`);
            const pr = add(`IFCCIRCLEPROFILEDEF(.AREA.,'Pin',${c2},${n(d / 2000)})`);
            const g = along(at(x, -0.1, side * yc - 0.06), at(x, -0.1, side * yc + 0.06), pr);
            const f = add(`IFCMECHANICALFASTENER(${s(guid(`${key}:${si}:${pname}`))},${own},${s(`${nm} ${si ? "R" : "L"}`)},${s(`Ø${d} stainless A4-70`)},'Pin',${g.pl},${g.shape},$,${n(d / 1000)},0.12,.USERDEFINED.)`);
            contained.push(f); (byMat["Stainless steel A4-70"] ||= []).push(f);
            props({ ref: f, key: `${key}:${si}` }, "PT_Design", key === "hinge" ? [["PT_Vertical_kN", gd.hinge.V], ["PT_Horizontal_kN", gd.hinge.Hf], ["PT_LugThickness_mm", gd.hinge.lugT]] : [["PT_Vertical_kN", gd.rollers.V], ["PT_WheelRating_kN", gd.rollers.wheelWLL], ["PT_Runway_m", gd.rollers.runway]]);
          }
        });
      }
    }
  }
  add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${s(guid("cont:" + pname))},${own},$,$,(${contained.join(",")}),${storey})`);
  Object.entries(byMat).forEach(([m, refs], i) => add(`IFCRELASSOCIATESMATERIAL(${s(guid(`mat${i}:${m}:${pname}`))},${own},$,$,(${refs.join(",")}),${material(m)})`));
  // project facts for MarineTwin
  props({ ref: project, key: "project" }, "MT_Project", [["MT_AssetName", pname], ["MT_AssetType", "Marina pontoon"], ["MT_VerticalDatum", "CD"], ["MT_DesignLife", +p.site.life]]);

  const iso = now.toISOString().slice(0, 19);
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');
FILE_NAME(${s(pname + ".ifc")},'${iso}',(${s(author || "")}),('AHM'),'Pontoon','Pontoon','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${lines.join("\n")}
ENDSEC;
END-ISO-10303-21;
`;
}
