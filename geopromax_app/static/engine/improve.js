// Ground improvement and soil behaviour beyond the basic models: stone columns
// (Priebe 1995), Janbu's stress-dependent modulus and collapse on wetting.
//
// Units: m, kPa.

const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const PA = 100; // Janbu's reference pressure, kPa (one atmosphere, near enough)

/** The share of the ground that stone columns take up, Ac / A. */
export function columnShare(c) {
  const s = num(c.spacing), d = num(c.dia);
  if (!(s > 0) || !(d > 0)) return 0;
  return (Math.PI * d * d) / 4 / ((c.pattern === "square" ? 1 : Math.sqrt(3) / 2) * s * s);
}

/** Priebe's basic improvement factor n for an area share a and a column friction angle (ν = 1/3 for the soil). */
export function priebe(a, phi) {
  const Kac = Math.tan(Math.PI / 4 - (num(phi) * Math.PI) / 360) ** 2;
  return 1 + a * ((5 - a) / (4 * Kac * (1 - a)) - 1);
}

/**
 * The factor a layer's settlement is divided by under a wide load on a grid of
 * columns: Priebe's n1, his basic factor with the columns' own compression
 * counted (`ratio` is the columns' constrained modulus over the soil's). His
 * depth factor would lower the settlement further and is left out.
 */
export function columnFactor(c, ratio) {
  const a = Math.min(0.9, columnShare(c));
  if (!c || !c.on || !(a > 0)) return 1;
  let share = a;
  if (ratio > 0 && Number.isFinite(ratio)) {
    if (ratio <= 1) return 1;
    // the share at which rigid columns would be as good as solid column material
    let lo = 1e-6, hi = 0.999999;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (priebe(mid, c.phi) < ratio) lo = mid; else hi = mid; }
    share = 1 / (1 / a + 1 / lo - 1);
  }
  return Math.max(1, priebe(share, c.phi));
}

/** Janbu (1963): strain from σ'0 to σ'f with the constrained modulus M = m·pa·(σ'/pa)^(1−j). */
export function janbuStrain(m, j, s0, sf) {
  if (!(m > 0)) return 0;
  const a = Math.max(s0, 1), b = Math.max(sf, 0.05 * a, Math.min(1, a));
  return Math.abs(j) < 1e-6 ? Math.log(b / a) / m : ((b / PA) ** j - (a / PA) ** j) / (m * j);
}
export const janbuModulus = (m, j, s) => m * PA * (Math.max(s, 1) / PA) ** (1 - j);

/**
 * Collapse on wetting: the strain measured in an oedometer flooded at a test
 * stress (ASTM D5333, usually at 200 kPa). It is taken in proportion to the
 * stress below that, and as the measured strain above it.
 */
export const collapseStrain = (c, s) => (num(c.strain) / 100) * Math.min(1, Math.max(0, s) / Math.max(1, num(c.at, 200)));
