// Typical soil and rock parameters for a first look. They are starting values for
// minimal input, not design values: every one is shown and can be overwritten
// with site data. gamma = bulk unit weight above water, gsat = saturated, kN/m3.
// Undrained strength su (kPa) at the top of the layer, increasing by suGrad per m.
// Permeability k (m/s), typical of the soil (Terzaghi, Peck and Mesri 1996), for the
// flow net; kRatio = kh / kv (layered soils are more permeable along the layers).

export const PRESETS = {
  softClay:   { name: "Soft clay",            gamma: 16.5, gsat: 17,   c: 2,  phi: 22, su: 20,  suGrad: 1.5, clay: true, k: 1e-9 },
  firmClay:   { name: "Firm clay",            gamma: 18,   gsat: 18.5, c: 5,  phi: 24, su: 50,  suGrad: 1,   clay: true, k: 1e-9 },
  stiffClay:  { name: "Stiff clay",           gamma: 19.5, gsat: 20,   c: 10, phi: 26, su: 100, suGrad: 0,   clay: true, k: 1e-10 },
  silt:       { name: "Silt",                 gamma: 18,   gsat: 19,   c: 2,  phi: 28, su: 0,   suGrad: 0,   clay: false, k: 1e-7 },
  looseSand:  { name: "Loose sand",           gamma: 17,   gsat: 19,   c: 0,  phi: 30, su: 0,   suGrad: 0,   clay: false, k: 1e-4 },
  sand:       { name: "Medium dense sand",    gamma: 18,   gsat: 20,   c: 0,  phi: 34, su: 0,   suGrad: 0,   clay: false, k: 5e-5 },
  denseSand:  { name: "Dense sand / gravel",  gamma: 19,   gsat: 21,   c: 0,  phi: 38, su: 0,   suGrad: 0,   clay: false, k: 1e-4 },
  fill:       { name: "Compacted fill",       gamma: 19,   gsat: 20.5, c: 2,  phi: 32, su: 0,   suGrad: 0,   clay: false, k: 1e-6 },
  claySilt:   { name: "Compacted clay fill",  gamma: 19,   gsat: 19.5, c: 8,  phi: 25, su: 75,  suGrad: 0,   clay: true, k: 1e-8 },
  rockfill:   { name: "Rock fill / quarry run", gamma: 19, gsat: 21,   c: 0,  phi: 40, su: 0,   suGrad: 0,   clay: false, k: 1e-2 },
  weakRock:   { name: "Weathered rock",       gamma: 22,   gsat: 23,   c: 30, phi: 35, su: 0,   suGrad: 0,   clay: false, k: 1e-6 },
  // rock masses by the generalised Hoek-Brown criterion (Hoek, Carranza-Torres and Corkum 2002)
  rockHB:     { name: "Rock mass (Hoek-Brown)", gamma: 25, gsat: 25.5, c: 0, phi: 0, su: 0, suGrad: 0, clay: false, hb: true, GSI: 45, mi: 10, sci: 25, D: 0, k: 1e-7 },
  weakRockHB: { name: "Weak rock, mudstone (Hoek-Brown)", gamma: 23, gsat: 23.5, c: 0, phi: 0, su: 0, suGrad: 0, clay: false, hb: true, GSI: 30, mi: 7, sci: 8, D: 0, k: 1e-8 },
  armourRock: { name: "Armour rock layer",    gamma: 16.4, gsat: 20,   c: 0,  phi: 45, su: 0,   suGrad: 0,   clay: false, k: 1 },
  underlayer: { name: "Underlayer rock",      gamma: 17,   gsat: 20.5, c: 0,  phi: 42, su: 0,   suGrad: 0,   clay: false, k: 1e-1 },
  concreteUnits: { name: "Concrete unit layer", gamma: 12.5, gsat: 17.5, c: 0, phi: 45, su: 0,  suGrad: 0,   clay: false, k: 1 },
};

export const PRESET_KEYS = ["softClay", "firmClay", "stiffClay", "silt", "looseSand", "sand", "denseSand", "fill", "claySilt", "rockfill", "weakRock", "rockHB", "weakRockHB"];

/** A soil as the engine sees it in a given state: drained (effective) or undrained (total). */
export function asMaterial(soil, undrained) {
  const m = material(soil, undrained);
  m.k = soil.k ?? 1e-6; m.kRatio = soil.kRatio || 1;
  // for the staged drawdown: the R envelope and whether the soil drains freely
  if (soil.cR !== undefined) m.cR = soil.cR;
  if (soil.phiR !== undefined) m.phiR = soil.phiR;
  if (soil.drains !== undefined) m.drains = soil.drains;
  // a set of joints (or bedding, or any weak direction): bases within ±range of its dip
  // take the joint's c', φ' instead of the mass strength (an anisotropic, "weak plane" model)
  if (Number.isFinite(soil.jointDip) && (soil.jointPhi > 0 || soil.jointC > 0)) {
    m.joint = { dip: soil.jointDip, c: soil.jointC || 0, phi: soil.jointPhi || 0, range: soil.jointRange > 0 ? soil.jointRange : 5 };
    if (soil.jointJRC > 0 && soil.jointJCS > 0) { m.joint.jrc = soil.jointJRC; m.joint.jcs = soil.jointJCS; }
  }
  // strength on a vertical plane as a share of that on a horizontal one (anisotropy)
  if (soil.aniso > 0 && soil.aniso !== 1 && !soil.hb) m.aniso = soil.aniso;
  // unsaturated strength above the water table: phi_b and the most suction counted (kPa)
  if (soil.phiB > 0 && !soil.hb) { m.phiB = soil.phiB; m.suctionMax = soil.suctionMax > 0 ? soil.suctionMax : 50; }
  // a curved (power) envelope on effective stress: tau = c' + a (sigma' + d)^b
  if (m.kind === "drained" && soil.curveA > 0) m.curve = { a: soil.curveA, b: soil.curveB > 0 ? Math.min(1, soil.curveB) : 0.8, d: soil.curveD || 0 };
  return m;
}
function material(soil, undrained) {
  if (soil.hb) return { name: soil.name, gamma: soil.gamma, gsat: soil.gsat, kind: "hb", ...hoekBrown(soil), c: 0, phi: 0 };
  if (undrained && soil.clay && (soil.su > 0 || soil.suRatio > 0)) {
    // with a ratio su/σv' (SHANSEP, Ladd 1991) su follows the effective overburden on each
    // slice base; su itself is then the least it can be
    return { name: soil.name, gamma: soil.gamma, gsat: soil.gsat, kind: "undrained", su: soil.su || 0, suGrad: soil.suGrad || 0, suMax: soil.suMax || 0, ratio: soil.suRatio > 0 ? soil.suRatio : 0, phi: 0, c: 0 };
  }
  return { name: soil.name, gamma: soil.gamma, gsat: soil.gsat, kind: "drained", c: soil.c, phi: soil.phi };
}

/** A soil from a project entry: a preset plus whatever the user typed over it. */
export function soilFrom(spec) {
  const base = PRESETS[spec?.preset] || PRESETS.sand;
  const out = { kRatio: 1, ...base, preset: spec?.preset || "sand" };
  for (const k of ["gamma", "gsat", "c", "phi", "su", "suGrad", "suMax", "suRatio", "jointDip", "jointC", "jointPhi", "jointRange", "jointJRC", "jointJCS", "aniso", "phiB", "suctionMax", "curveA", "curveB", "curveD", "GSI", "mi", "sci", "D", "k", "kRatio", "cR", "phiR"]) {
    const v = spec?.[k];
    if (v !== undefined && v !== null && v !== "" && Number.isFinite(+v)) out[k] = +v;
  }
  // an undrained strength typed in means the layer is checked undrained in the short term
  if (spec?.su !== undefined && spec.su !== null && spec.su !== "" && +spec.su > 0) out.clay = true;
  if (+spec?.suRatio > 0) out.clay = true;
  if (spec?.clay !== undefined) out.clay = !!spec.clay;
  if (spec?.drains === true || spec?.drains === "yes") out.drains = true;
  else if (spec?.drains === false || spec?.drains === "no") out.drains = false;
  if (spec?.name) out.name = String(spec.name).slice(0, 40);
  return out;
}

// ---------------------------------------------------------------- Hoek-Brown

/**
 * Generalised Hoek-Brown constants of a rock mass (Hoek, Carranza-Torres and Corkum
 * 2002): GSI, mi, intact strength sci (MPa) and disturbance D. Stresses come out in kPa.
 */
export function hoekBrown({ GSI, mi, sci, D = 0 }) {
  const g = Math.max(5, Math.min(100, +GSI || 0)), d = Math.max(0, Math.min(1, +D || 0));
  const mb = (+mi || 1) * Math.exp((g - 100) / (28 - 14 * d));
  const s = Math.exp((g - 100) / (9 - 3 * d));
  const a = 0.5 + (Math.exp(-g / 15) - Math.exp(-20 / 3)) / 6;
  return { GSI: g, mi: +mi, sci: +sci, D: d, mb, s, a, sigci: Math.max(1, +sci || 0) * 1000 };
}

/**
 * Shear strength of a Hoek-Brown rock mass on a plane with effective normal stress sn
 * (kPa), as the tangent to the envelope there: { c, tanphi, tau, s3 }. Balmer (1952):
 * with k = dsigma1/dsigma3, sn = s3 + (s1 - s3) / (k + 1), tau = (s1 - s3) sqrt(k) / (k + 1),
 * and the tangent friction angle has sin(phi) = (k - 1) / (k + 1).
 */
export function hbTangent(hb, sn) {
  const { mb, s, a, sigci } = hb;
  const t3 = -s * sigci / mb;                    // sigma3 where the envelope meets tension
  const at = (s3) => {
    const base = Math.max(1e-12, mb * s3 / sigci + s);
    const d = sigci * Math.pow(base, a);          // sigma1 - sigma3
    const k = 1 + a * mb * Math.pow(base, a - 1);
    return { s3, d, k, sn: s3 + d / (k + 1), tau: d * Math.sqrt(k) / (k + 1) };
  };
  const target = Math.max(0, sn);
  let lo = t3 * (1 - 1e-9), hi = Math.max(target, 1);
  while (at(hi).sn < target) hi *= 2;
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2;
    if (m <= lo || m >= hi) break;
    if (at(m).sn < target) lo = m; else hi = m;
  }
  const r = at((lo + hi) / 2);
  const tanphi = (r.k - 1) / (2 * Math.sqrt(r.k));
  return { tanphi, c: r.tau - target * tanphi, tau: r.tau, s3: r.s3 };
}

/**
 * The tangent to a curved strength envelope at effective normal stress sn (kPa): { c, tanphi, tau }.
 * Power curve: tau = c + a (sn + d)^b (k scales it for direction, add is suction strength).
 * Barton and Choubey (1977) joints (bb): tau = c + sn tan(phir + JRC log10(JCS / sn)), with the
 * angle held at most 70° at low stress (Barton 1976) and JCS / sn at least 1.
 */
export function curveTangent(nl, sn) {
  const s = Math.max(0, sn), k = nl.k ?? 1, add = nl.add || 0;
  if (nl.bb) {
    const sx = Math.max(s, 1e-3), r = Math.max(1, nl.jcs / sx);
    let th = nl.phir + nl.jrc * Math.log10(r), dth = r > 1 ? -nl.jrc / (Math.LN10 * sx) : 0;
    if (th > 70) { th = 70; dth = 0; }
    const t = Math.tan(th * Math.PI / 180), tau = nl.c + s * t;
    const slope = Math.max(0, t + s * (1 + t * t) * dth * Math.PI / 180);
    return { c: tau - s * slope, tanphi: slope, tau };
  }
  const a = nl.a || 0, b = nl.b ?? 1, d = nl.d || 0, base = Math.max(1e-9, s + d);
  const tau = k * (nl.c + a * Math.pow(base, b)) + add;
  const slope = k * a * b * Math.pow(base, b - 1);
  return { c: tau - s * slope, tanphi: slope, tau };
}

/**
 * The Mohr-Coulomb fit of Hoek et al. (2002) over sigma3 from the tensile strength to
 * sigma3max, with sigma3max for slopes from the rock-mass strength and the slope height H
 * (sigma'3max / sigma'cm = 0.72 (sigma'cm / gamma H)^-0.91). For the record and for comparison.
 */
export function hbEquivalent(hb, gamma, H) {
  const { mb, s, a, sigci } = hb;
  const scm = sigci * ((mb + 4 * s - a * (mb - 8 * s)) * Math.pow(mb / 4 + s, a - 1)) / (2 * (1 + a) * (2 + a));
  const s3max = 0.72 * scm * Math.pow(scm / (gamma * Math.max(1, H)), -0.91);
  const s3n = s3max / sigci;
  const q = Math.pow(s + mb * s3n, a - 1);
  const sinphi = 6 * a * mb * q / (2 * (1 + a) * (2 + a) + 6 * a * mb * q);
  const c = sigci * ((1 + 2 * a) * s + (1 - a) * mb * s3n) * q / ((1 + a) * (2 + a) * Math.sqrt(1 + 6 * a * mb * q / ((1 + a) * (2 + a))));
  return { c, phi: Math.asin(sinphi) * 180 / Math.PI, s3max, scm };
}
