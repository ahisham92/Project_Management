// Every design value Pontoon takes from a standard lives here, with where it came
// from, so a checker can find and challenge each number in one place.
//
// `src` names the document and clause. `check` is set where the value was taken
// from a secondary source or an earlier edition and should be confirmed against
// the licensed current edition before a design is issued; the Report prints
// these flags.

export const REF = {
  AS3962: "AS 3962:2020 Marina design",
  AS1170_0: "AS/NZS 1170.0:2002 Structural design actions — General principles",
  AS1170_2: "AS/NZS 1170.2:2021 Structural design actions — Wind actions",
  AS4997: "AS 4997-2005 Guidelines for the design of maritime structures",
  AS2159: "AS 2159-2009 Piling — Design and installation",
  AS3600: "AS 3600:2018 Concrete structures",
  AS4100: "AS 4100:2020 Steel structures",
  AS1720: "AS 1720.1:2010 Timber structures — Design methods",
  TMR: "Qld TMR Design Criteria for Floating Walkways and Pontoons (Oct 2015)",
  EN1993_5: "EN 1993-5:2007 Piling (corrosion loss tables)",
  AS1170_4: "AS 1170.4:2007 (R2018) Structural design actions — Earthquake actions in Australia",
  AS1664: "AS/NZS 1664.1:1997 Aluminium structures — Limit state design",
  DNV: "DNV-OS-E302 Offshore mooring chain (chain strength and mass formulas)",
};

// ---------------------------------------------------------------- AS 3962 loads

/** Table 4.1 flotation and stability loads (kPa), by access (Cl 4.3). */
export const FLOTATION = {
  unrestricted: { flotation: 3.0, stability: 2.0 },
  restricted: { flotation: 2.0, stability: 1.5 },
  src: "AS 3962 Table 4.1, Cl 4.7.3",
};
/** Cl 4.13.2.2 rowing and sailing-launch pontoons: lighter stability load, higher freeboard, near-full waterplane. */
export const LAUNCHING = {
  stability: 1.0, freeboard: 0.125, waterplane: 0.85, personKN: 0.8,
  src: "AS 3962 Cl 4.13.2.2",
};
/** Cl 4.7.2 structural live load on floating walkways and fingers. */
export const DECK_LIVE = { udl: 3.0, point: 4.5, src: "AS 3962 Cl 4.7.2 (a)–(c)" };
/** Cl 4.5 gangway live loads. */
export const GANGWAY_LIVE = {
  unrestricted: { udl: 4.0, point: 4.5 }, restricted: { udl: 3.0, point: 4.5 },
  src: "AS 3962 Cl 4.5.1, 4.5.2",
};
/** Freeboard criteria. */
export const FREEBOARD = {
  reserve: 0.050,          // Cl 4.7.1(b): 50 mm reserve buoyancy under the flotation load
  stabilityMin: 0.050,     // Cl 4.13.2.1: 50 mm to top of flotation, opposite chine submerged
  responseCheck: { freeboard: 0.500, draft: 0.150 }, // Cl 4.13.2.3 rapid response (the 2001 edition's 500 mm / 150 mm trigger, kept as a prompt)
  waterAccess: 0.500,      // Cl 5.1.2: access from the water needed when freeboard > 500 mm
  tmr: { min: 0.375, max: 0.500, src: "TMR Table 4.2.1 / 4.2.2" },
  src: "AS 3962 Cl 4.7.1, 4.13.2, 5.1.2",
};

/** Cl 4.2 strength load combinations (environmental factors). */
export const COMBOS = [
  { key: "env", name: "Wind + 1.5 current + 1.5 wave (HAT)", wind: 1.0, current: 1.5, wave: 1.5, level: "HAT", src: "AS 3962 Cl 4.2(a)(i),(ii)" },
  { key: "envLAT", name: "Wind + 1.5 current + 1.5 wave (LAT)", wind: 1.0, current: 1.5, wave: 1.5, level: "LAT", src: "AS 3962 Cl 4.2 Note 2" },
  { key: "flood", name: "0.8 wind + 1.25 current + 1.25 wave (max level)", wind: 0.8, current: 1.25, wave: 1.25, level: "MAX", src: "AS 3962 Cl 4.2(a)(iii)", when: "surge" },
  { key: "berthHAT", name: "1.25 × berthing impact (HAT)", berthing: 1.25, level: "HAT", src: "AS 3962 Cl 4.2(c), 4.9" },
  { key: "berthLAT", name: "1.25 × berthing impact (LAT)", berthing: 1.25, level: "LAT", src: "AS 3962 Cl 4.2(c), 4.9" },
];

/** Table 4.3 wind drag coefficients, Table 4.5 stream drag coefficients. */
export const CD_WIND = { vesselBow: 0.9, vesselBeam: 1.1, tubularPile: 1.2, rectangular: 2.0, src: "AS 3962 Table 4.3 (upper values)" };
export const CD_CURRENT = {
  pileSmooth: 0.70, pileRough: 1.40, squareSharp: 2.2, squareRounded: 1.0, debris: 1.0,
  vesselBow: 0.3, vesselBeamHull: 0.6, vesselBeamKeel: 1.2, src: "AS 3962 Table 4.5",
};
export const CURRENT_MIN = { v: 1.0, src: "AS 3962 Cl 4.8.4.2 (minimum 1.0 m/s)" };
export const DEBRIS = { depthFactor: 2.0, minForce: 10.0, src: "AS 3962 Cl 4.8.4.4 (mat ≥ 2 × draft; ≥ 10 kN/m)" };
export const WAVE_MIN = { force: 2.0, src: "AS 3962 Cl 4.8.2.3 (minimum 2 kN/m horizontal)" };
export const WAVE_DESIGN = { H1overHs: 1.67, src: "AS 3962 Cl 4.8.2.2 (H1, mean of highest 1 %; Rayleigh H1/Hs = 1.67)" };
/** Cl 4.8.3.3 wind: qz = 0.0006 V² kPa (½·1.2·V² Pa), F = CD A qz. Vessel group: 20 % on leeward boats. */
export const WIND = { rho: 1.2, leeward: 0.2, src: "AS 3962 Cl 4.8.3; AS/NZS 1170.2 Cl 2.4.1 (ρair = 1.2 kg/m³)" };
export const BERTHING = { v: 0.3, vLarge: 0.2, vXL: 0.15, src: "AS 3962 Cl 4.9 (≥ 0.3 m/s; 0.2 m/s for 25 m to 34 m, 0.15 m/s over 34 m)" };
export const berthingSpeed = (L) => (L > 34 ? BERTHING.vXL : L >= 25 ? BERTHING.vLarge : BERTHING.v);
/** Table 4.6 minimum design vessel displacement (t) by length; 95 % of vessels do not exceed it. */
export const DISPLACEMENT = [[10, 7], [12, 12], [15, 20], [18, 33], [20, 44], [25, 80], [30, 180], [35, 270], [40, 360], [45, 470], [50, 600]];
/** Table 4.6 minimum, interpolated; below 10 m (not tabulated) scaled with L³ from the 10 m value. */
export const minDisplacement = (L) => (L < 10 ? 7 * (L / 10) ** 3 : interp(DISPLACEMENT, L));
export const WATER = { sea: 1026, fresh: 1000, src: "AS 3962 Cl 4.8.4.3" };

/** Table 4.2 good wave climate (Hs, m), 1 in 50 y and 1 y events. */
export const WAVE_CLIMATE = {
  rows: [
    { dir: "Head seas, T < 2 s", y50: null, y1: 0.3 },
    { dir: "Head seas, T > 2 s", y50: 0.6, y1: 0.3 },
    { dir: "Oblique seas, T > 2 s", y50: 0.4, y1: 0.3 },
    { dir: "Beam seas, T < 2 s", y50: null, y1: 0.3 },
    { dir: "Beam seas, T > 2 s", y50: 0.25, y1: 0.15 },
  ],
  factors: { excellent: 0.75, good: 1.0, moderate: 1.25 },
  maxOverModerate: 1.5, // Table 4.2 Note: maximum wave height ≤ 1.5 × the moderate Hs criterion
  intermediatePiles: 0.4, // Cl 4.8.2.1: head sea 1 in 50 y over 0.4 m with double berths → consider intermediate mooring piles
  src: "AS 3962 Table 4.2, Cl 4.8.2.1",
};

/** Table 4.4 vessel windage (m²): [length, motor head, motor beam, yacht head, yacht beam]. */
export const WINDAGE = [
  [8, 5, 16, 4, 11], [10, 7, 22, 5, 15], [12, 11, 29, 6, 20], [15, 18, 45, 9, 28], [18, 22, 64, 11, 40],
  [20, 24, 76, 12, 44], [25, 30, 95, 15, 60], [30, 45, 120, 35, 92], [35, 54, 167, 36, 122],
  [40, 78, 213, 40, 182], [45, 85, 264, 50, 210], [50, 90, 285, 60, 249],
];
/** Table 3.1 draughts (m): [length, power average, power 95 %, yacht average, yacht 95 %]. */
export const DRAUGHT = [
  [8, 0.7, 0.9, 1.3, 1.5], [10, 0.9, 1.1, 1.6, 1.8], [12, 1.0, 1.3, 1.8, 2.4], [15, 1.2, 1.5, 2.2, 2.8],
  [20, 1.4, 1.8, 2.6, 3.5], [25, 1.6, 2.0, 2.8, 3.9], [30, 1.9, 2.4, 3.4, 4.3], [35, 2.2, 2.8, 3.8, 5.0],
  [40, 2.3, 3.0, 4.2, 5.8], [45, 2.4, 3.1, 4.2, 5.8], [50, 2.6, 3.3, 4.2, 5.8],
];
/** Table 3.2 beam (m) of mono-hull boats by length. */
export const BEAM = [
  [6, 3.0], [7, 3.2], [8, 3.4], [9, 3.7], [10, 3.9], [11, 4.1], [12, 4.3], [13, 4.5], [14, 4.7], [15, 4.9],
  [16, 5.2], [17, 5.3], [18, 5.5], [19, 5.7], [20, 5.9], [21, 6.2], [22, 6.3], [23, 6.5], [24, 6.7], [25, 7.0],
  [27.5, 7.5], [30, 7.6], [35, 8.2], [40, 8.8], [45, 9.4], [50, 10.0],
];
/** Table 3.4 clear gangway width (m) by number of berths: [berths up to, general, accessible]. */
export const GANGWAY_WIDTH = [[10, 1.0, 1.2], [60, 1.2, 1.2], [120, 1.5, 1.8], [Infinity, 1.8, 1.8]];
/** Table 3.5 gangway slopes (1 in n). General berths: 1:4 at CD. Accessible: 1:14 for ≥ 80 % of the time and 1:8 at worst, gangway ≤ 25 m. */
export const GANGWAY_SLOPE = { general: 4.0, accessible80: 14.0, accessibleMax: 8.0, accessibleLength: 25, src: "AS 3962 Cl 3.6.2, Table 3.5" };
/** Cl 3.5.2 Table 3.3 minimum clear walkway widths (m), Cl 3.5.4 fingers. Accessible berths within 200 m of the land. */
export const WALKWAY = {
  general: { primary: 1.5, primaryOver200: 2.4, secondary: 1.5, secondaryOver200: 1.8 },
  accessible: { primary: 1.8, secondary: 1.5, maxLength: 200 },
  fingerLength: 0.8, fingerWidth: 0.9, fingerTip: 0.6, src: "AS 3962 Cl 3.5.2 Table 3.3, Cl 3.5.4",
};
/** Cl 4.14 pile heights: 1 in 100 ARI level with wave action and sea level rise. Cl 4.16: 25 year minimum design life. */
export const PILE_HEIGHT = { ari: 100, src: "AS 3962 Cl 4.14" };
export const MIN_LIFE = { years: 25, src: "AS 3962 Cl 4.16 (marina structures, gangways and piling)" };

// ---------------------------------------------------------------- AS 4997

/** AS 4997 Table 5.1 design working life by category of maritime structure (years). */
export const DESIGN_LIFE = {
  temporary: { life: 5, name: "Temporary works" },
  small: { life: 25, name: "Small craft facilities (marinas, pontoons, boat ramps)" },
  normal: { life: 50, name: "Normal commercial structures" },
  special: { life: 100, name: "Special structures (residential, defence, major infrastructure)" },
  src: "AS 4997 Cl 5.2, Table 5.1",
  check: true,
};
/** Serviceability: wind for SLS at 1/25 annual probability, unfactored environmental loads. */
export const SLS = {
  windR: 25, factors: { wind: 1.0, current: 1.0, wave: 1.0 },
  pileDeflection: 0.15, // m at the guide: project criterion (roller travel / gangway seating), editable
  src: "AS/NZS 1170.0 Cl 4.3, Appendix C (SLS, 1/25); AS 4997 Cl 4.3 (serviceability limit states)",
  check: true,
};
/** AS 4997 Section 6 durability: what concrete pontoon shells rely on instead of AS 3600 cover. */
export const DURABILITY = {
  concreteShell: { minFc: 40, src: "AS 4997 Section 6; AS 3600 Table 4.3 exposure C2 (tidal/splash)" },
};

// ---------------------------------------------------------------- AS 1170.4 earthquake

/** AS 1170.4 Table 3.1 probability factor kp by annual probability of exceedance (1/P years). */
export const KP = [[20, 0.20], [25, 0.25], [50, 0.35], [100, 0.5], [200, 0.7], [250, 0.75], [500, 1.0], [800, 1.25], [1000, 1.3], [1500, 1.5], [2000, 1.7], [2500, 1.8]];
/** AS/NZS 1170.0 Table F2 annual probability (1/P years) for earthquake, by design life and importance. */
export const RETURN_PERIOD_EQ = {
  5: { 1: 25, 2: 50, 3: 100, 4: 250 }, 25: { 1: 50, 2: 250, 3: 500, 4: 1000 },
  50: { 1: 100, 2: 500, 3: 1000, 4: 2500 }, 100: { 1: 250, 2: 1000, 3: 2500, 4: 2500 },
  src: "AS/NZS 1170.0 Table F2 (earthquake)",
};
/** AS 1170.4 Table 6.4 spectral shape factor Ch(T): [T=0, slope to 0.1 s, plateau, a/T to 1.5 s, b/T² beyond]. */
export const SPECTRUM = {
  Ae: [0.8, 15.5, 2.35, 0.704, 1.056], Be: [1.0, 19.4, 2.94, 0.88, 1.32], Ce: [1.3, 23.8, 3.68, 1.25, 1.874],
  De: [1.1, 25.8, 3.68, 1.98, 2.97], Ee: [1.1, 25.8, 3.68, 3.08, 4.62],
  src: "AS 1170.4 Cl 6.4, Table 6.4 (spectral shape factor)", check: true,
};
export function spectralShape(site, T) {
  const [c0, sl, top, a, b] = SPECTRUM[site] || SPECTRUM.De;
  if (T <= 0) return c0;
  if (T <= 0.1) return c0 + sl * T;
  if (T <= 1.5) return Math.min(top, a / T);
  return b / (T * T);
}
export const kpOf = (P) => interp(KP, P);
export const EQ = { kpZmin: 0.08, Sp: 1.0, mu: 1.0, src: "AS 1170.4 Cl 3.1 (kpZ ≥ 0.08), Cl 6.2, Table 6.5(A) (elastic: μ = 1, Sp = 1)" };

// -------------------------------------------------- AS/NZS 1170.0 and 1170.2

/** AS/NZS 1170.0 Table F2: annual probability of exceedance (1/R) for wind, by design life and importance level. */
export const RETURN_PERIOD = {
  5: { 1: 25, 2: 50, 3: 100, 4: 250 },
  25: { 1: 50, 2: 200, 3: 500, 4: 1000 },
  50: { 1: 100, 2: 500, 3: 1000, 4: 2500 },
  100: { 1: 500, 2: 1000, 3: 2500, 4: 2500 },
  src: "AS/NZS 1170.0 Table F2 (wind)",
};

/** AS/NZS 1170.2 Table 3.1(A) regional wind speed VR (m/s) for return period R (years). */
export const REGIONS = {
  A0: { name: "A0", f: (R) => 67 - 41 * R ** -0.1 },
  A1: { name: "A1", f: (R) => 67 - 41 * R ** -0.1 },
  A2: { name: "A2", f: (R) => 67 - 41 * R ** -0.1 },
  A3: { name: "A3", f: (R) => 67 - 41 * R ** -0.1 },
  A4: { name: "A4", f: (R) => 67 - 41 * R ** -0.1 },
  A5: { name: "A5", f: (R) => 67 - 41 * R ** -0.1 },
  W: { name: "W (Wellington region, NZ)", f: (R) => 104 - 70 * R ** -0.045 },
  B1: { name: "B1", f: (R) => 106 - 92 * R ** -0.1 },
  B2: { name: "B2", f: (R) => 106 - 92 * R ** -0.1 },
  C: { name: "C (tropical cyclone)", f: (R) => 1.05 * (122 - 104 * R ** -0.1) },
  D: { name: "D (severe tropical cyclone)", f: (R) => 1.1 * (156 - 142 * R ** -0.1) },
  src: "AS/NZS 1170.2:2021 Table 3.1(A) (C and D with FC = 1.05, FD = 1.1 for R ≥ 50)",
};
export const regionalSpeed = (region, R) => +(REGIONS[region] || REGIONS.A2).f(R);

/** AS/NZS 1170.2 Table 4.1 Mz,cat for TC2 (water surfaces, ultimate). AS 3962 Cl 4.8.3.1: TC1 inappropriate. */
export const MZCAT_TC2 = [[0, 0.91], [5, 0.91], [10, 1.00], [15, 1.05], [20, 1.08], [30, 1.12]];
export const MZCAT_SRC = "AS/NZS 1170.2 Table 4.1, terrain category 2 (water surfaces)";

// ---------------------------------------------------------------- AS 4100 steel

export const STEEL = {
  E: 200000, G: 80000, phi: 0.9,
  grades: {
    C250: { name: "C250L0 (AS/NZS 1163)", fy: () => 250, fu: 320, formed: "cold" },
    C350: { name: "C350L0 (AS/NZS 1163)", fy: () => 350, fu: 430, formed: "cold" },
    C450: { name: "C450L0 (AS/NZS 1163)", fy: () => 450, fu: 500, formed: "cold" },
    G350: { name: "Grade 350 plate, spiral/ERW (AS/NZS 3678, 3679.1)", fy: (t) => (t <= 12 ? 360 : t <= 20 ? 350 : 340), fu: 450, formed: "fabricated", check: true },
  },
  chs: { flexure: { lp: 50, ly: 120 }, axial: { ly: 82 }, src: "AS 4100 Table 5.2, Table 6.2.4 (CHS)" },
  src: "AS 4100 Cl 5.2, 5.11.4, 6.2, 6.3.3, 8.3, 8.4",
};
/** EN 1993-5 Table 4-2 loss of thickness (mm, one face) in sea water. Used where no site data exist. */
export const CORROSION = {
  splash: { 5: 0.55, 25: 1.9, 50: 3.75, 75: 5.6, 100: 7.5 },
  immersed: { 5: 0.25, 25: 0.9, 50: 1.75, 75: 2.6, 100: 3.5 },
  soil: { 5: 0, 25: 0.30, 50: 0.60, 75: 0.90, 100: 1.20 },
  src: "EN 1993-5 Table 4-2 / 4-1 (sea water, temperate; AS 2159 Cl 6.5 requires an allowance for the exposure)",
  check: true,
};

/** AS 4100 Cl 9.3.2 bolts and threaded rods: [name, fuf MPa]; stress area As and core area Ac (mm², AS 1275). */
export const BOLT = {
  grades: { "A4-70": { name: "Stainless A4-70 (ISO 3506)", fuf: 700 }, "8.8": { name: "Property class 8.8, galvanised", fuf: 830 }, "4.6": { name: "Property class 4.6, galvanised", fuf: 400 } },
  sizes: [[16, 157, 144], [20, 245, 225], [24, 353, 324], [30, 561, 519], [36, 817, 759]],
  phi: 0.8, src: "AS 4100 Cl 9.3.2.1 (shear, kr = 1, threads in the plane), 9.3.2.2 (tension), 9.3.2.3 (combined)",
};
/** Square hollow sections, cold-formed C350L0 (AS/NZS 1163), for guide frames and gangway chords: [b, t]. */
export const SHS = [[75, 4], [89, 5], [100, 5], [100, 6], [125, 6], [150, 6], [150, 9], [200, 9], [250, 9]];
/**
 * Aluminium 6061-T6 extrusions, AS/NZS 1664.1 Table 3.3(A): unwelded and welded (within 25 mm of a
 * weld, t ≤ 9.5 mm) strengths (MPa); resistance factors (Cl 3.4); fillet weld shear strength of the
 * filler (Cl 7.3, Table 7.3); E for buckling.
 */
export const ALUMINIUM = {
  fty: 240, ftu: 260, fsy: 140, fsu: 165, E: 70000, kt: 1.0, density: 2700,
  ftyw: 105, ftuw: 165, fcyw: 105, fsuw: 100, haz: 25,
  phiY: 0.95, phiU: 0.85, phiC: 0.85, phiB: 0.85, phiV: 0.90, phiW: 0.75, bearingPin: 1.5,
  filler: { "4043": 80, "5356": 117, "5556": 138 },
  name: "6061-T6", aged: true, alloy: "6061-T6",
  src: "AS/NZS 1664.1 Table 3.3(A) (6061-T6 unwelded and welded), Cl 3.4, Section 7 (welded construction)",
  check: true,
};
/** Aluminium SHS / RHS extrusions for gangway and frame members [h, b, t] (mm). Confirm stock with the extruder. */
export const ALU_SHS = [[40, 40, 3], [50, 50, 3], [50, 50, 4], [65, 65, 3], [65, 65, 5], [75, 75, 4], [75, 75, 6], [100, 100, 4], [100, 100, 6], [125, 125, 6], [150, 150, 6], [150, 150, 8]];
export const ALU_RHS = [[100, 50, 4], [125, 50, 4], [150, 50, 5], [150, 75, 5], [200, 75, 6], [200, 100, 6], [250, 100, 6], [250, 100, 8], [300, 100, 8], [300, 150, 8], [350, 150, 10]];
/** Cold-formed C350L0 RHS / SHS (AS/NZS 1163) for steel gangways and frames [h, b, t]. */
export const STEEL_SHS = [[50, 50, 3], [65, 65, 3], [75, 75, 4], [89, 89, 5], [100, 100, 5], [100, 100, 6], [125, 125, 6], [150, 150, 6], [150, 150, 9]];
export const STEEL_RHS = [[100, 50, 3], [125, 75, 4], [150, 50, 5], [150, 100, 5], [200, 100, 5], [200, 100, 6], [250, 150, 6], [250, 150, 9], [300, 200, 8], [300, 200, 10]];
/** Sawn hardwood frame members [depth, breadth] (mm), F-grade per TIMBER. */
export const TIMBER_RECT = [[150, 50], [200, 50], [200, 75], [250, 75], [300, 75], [300, 100], [350, 100], [400, 100]];
/** AS 4100 Cl 9.7.3.10 fillet welds: φ = 0.8 (SP), fuw = 490 MPa (E49XX), kr = 1. */
export const STEEL_WELD = { phi: 0.8, fuw: 490, legs: [6, 8, 10, 12], src: "AS 4100 Cl 9.7.3.10 (SP category, E49XX)" };
/** Pins and axles: stainless A4-70 (fuf 700, 0.2 % proof 450 MPa), double shear on the plain shank. */
export const PIN = { sizes: [16, 20, 24, 30, 36, 42, 48, 56], fuf: 700, fy: 450, phiV: 0.8, phiM: 0.9, src: "AS 4100 Cl 9.3.2.1 (shank in shear, φ = 0.8), Cl 5.1 (pin in bending, φ = 0.9), stainless A4-70 (ISO 3506)", check: true };
/** AS/NZS 1170.1 Table 3.3 barrier actions, occupancy C3 (areas open to crowds): top-edge 0.75 kN/m horizontal and vertical. */
export const HANDRAIL = { horizontal: 0.75, vertical: 0.75, infill: 1.0, src: "AS/NZS 1170.1 Table 3.3 (C3, top edge 0.75 kN/m; infill 1.0 kPa)", check: true };
/** Restraint of compression members, AS 4100 Cl 6.6.3: 2.5 % of the member force. Used for the gangway's U-frame posts. */
export const RESTRAINT = { factor: 0.025, src: "AS 4100 Cl 6.6.3 (restraint force 0.025 N*); U-frame per BS 5400-3 Cl 9.6.4 / EN 1993-2 Cl 6.3.4.2" };
/** Gangway roller and hinge friction coefficient (seized roller sliding on a stainless runway), project value. */
export const GANGWAY_ROLLER = { mu: 0.2, margin: 0.3, src: "Project criterion: μ = 0.2 at a seized roller; 300 mm extra runway each end", check: true };
/** Gangway serviceability and comfort, project criteria (no AS value). */
export const GANGWAY_SLS = { deflection: 300, frequency: 3.0, deadKPa: 0.6, src: "Project criteria: live deflection ≤ span/300, first vertical frequency ≥ 3 Hz (pedestrian comfort)", check: true };

// ---------------------------------------------------------------- moorings

/** Studless chain, grade R3 (DNV-OS-E302): MBL = 0.0223 d² (44 − 0.08 d) kN, mass 0.0199 d² kg/m (d mm). */
export const CHAIN = {
  sizes: [16, 19, 22, 26, 28, 32, 36, 40, 44, 48, 52],
  mbl: (d) => 0.0223 * d * d * (44 - 0.08 * d), mass: (d) => 0.0199 * d * d,
  corrosion: 0.3, // mm of diameter per year, splash/bottom (DNV-OS-E301 Table 8.1 order of magnitude)
  fos: 3.0,       // MBL / maximum tension, intact, static analysis of a small-craft mooring
  src: "DNV-OS-E302 Ch 2 Sec 2 (R3 studless); FOS 3 on MBL for a static catenary", check: true,
};
/** Bow shackles, alloy, bolt type (Green Pin G-4163 / Crosby G-2130 class): [WLL t, body Ø, pin Ø, inside width] mm. MBS = 6 × WLL. */
export const SHACKLE = {
  sizes: [[2, 13, 16, 20], [3.25, 16, 19, 27], [4.75, 19, 22, 32], [6.5, 22, 25, 37], [8.5, 25, 28, 43], [9.5, 28, 32, 46], [12, 32, 35, 52], [13.5, 35, 38, 57], [17, 38, 42, 60], [25, 45, 50, 74], [35, 50, 57, 83], [42.5, 57, 65, 95], [55, 65, 70, 105], [85, 75, 83, 127], [120, 89, 95, 146]],
  endLink: 1.6, // the pin goes through an enlarged end link, clear width about 1.6 d
  src: "Manufacturer's tables (MBS = 6 × WLL, EN 13889 / US Fed. Spec. RR-C-271); corrosion of the body as for the chain", check: true,
};
/** Mooring padeye and attachment: G350 plate (AS/NZS 3678), fu = 450 MPa; through-bolted with a backing plate. */
export const PADEYE = { fy: 350, fu: 450, plates: [16, 20, 25, 32, 40], src: "AS 4100 Cl 7.2, 9.2.2.4, 9.7.3.10; AS 3600 Cl 9.3.3 (punching), Cl 12.6 (bearing)" };
export const ANCHOR = { mu: { sand: 0.5, clay: 0.3, rock: 0.5 }, fos: 1.5, gammaC: 24.0, src: "Dead-weight block on the seabed: sliding with friction μ, FOS 1.5", check: true };
/** AS 3962 Cl 3.1.2 fairway between berth ends: at least 1.5 × the design vessel length (1.75 L preferred). */
export const FAIRWAY = { factor: 1.5, preferred: 1.75, src: "AS 3962 Cl 3.1.2 (fairway ≥ 1.5 L, 1.75 L preferred)" };

// ------------------------------------------------------------- AS 3600 concrete

export const CONCRETE = {
  Es: 200000, ecu: 0.003, fsy: 500,
  alpha2: (fc) => Math.max(0.67, 0.85 - 0.0015 * fc),
  gamma: (fc) => Math.max(0.67, 0.97 - 0.0025 * fc),
  /** Table 3.1.2 mean modulus Ecj (MPa) for ρ = 2400 kg/m³. */
  EcTable: [[20, 24000], [25, 26700], [32, 30100], [40, 32800], [50, 34800], [65, 37400], [80, 39600], [100, 42200]],
  Ec: (fc) => interp(CONCRETE.EcTable, fc),
  phiBending: (kuo) => Math.min(0.85, Math.max(0.65, 1.24 - (13 * kuo) / 12)),
  phiShear: 0.7, phiCompression: 0.65,
  /** Concrete in the plastic block of a concrete-filled steel tube, and the stiffness factor for its core. */
  cfst: 0.85, cfstKe: 0.6,
  cover: { B1: { 32: 30, 40: 25, 50: 20 }, B2: { 40: 35, 50: 25 }, C1: { 40: 50, 50: 40 }, C2: { 50: 65 } },
  exposure: { submerged: "B2", tidal: "C2", spray: "C1", src: "AS 3600 Table 4.3" },
  src: "AS 3600 Cl 3.1.2, 3.2.2, 8.1.3, 8.2.4, Table 2.2.2, Table 4.10.3.2",
};

// ---------------------------------------------------------------- AS 1720.1 timber

export const TIMBER = {
  grades: {
    F14: { fb: 36, fs: 3.3, fc: 27, E: 12000 },
    F17: { fb: 42, fs: 3.6, fc: 34, E: 14000 },
    F22: { fb: 52, fs: 4.2, fc: 41, E: 16000 },
    F27: { fb: 67, fs: 5.1, fc: 49, E: 18500 },
  },
  phi: 0.75, k1: 1.0,
  src: "AS 1720.1 Table H2.1 (F-grade characteristic values), Cl 3.2.1; φ per Table 2.1 for the grade and category",
  check: true,
};

// ---------------------------------------------------------------- AS 2159 piles

/** Basic geotechnical strength reduction factor φgb vs average risk rating. */
export const PHI_GB = {
  bands: [[1.5, 0.67, 0.76], [2.0, 0.61, 0.70], [2.5, 0.56, 0.64], [3.0, 0.52, 0.60], [3.5, 0.48, 0.56], [4.0, 0.45, 0.53], [4.5, 0.42, 0.50], [Infinity, 0.40, 0.47]],
  src: "AS 2159 Table 4.3.2(C) (low / high redundancy)",
  check: true,
};
export function phiGb(arr, highRedundancy = false) {
  const b = PHI_GB.bands.find(([lim]) => arr <= lim);
  return highRedundancy ? b[2] : b[1];
}

// ---------------------------------------------------------------- helpers

/** Linear interpolation in a table of [x, ...ys], clamped at the ends. */
export function interp(table, x, col = 1) {
  if (x <= table[0][0]) return table[0][col];
  for (let i = 1; i < table.length; i++) {
    const [x1] = table[i], [x0] = table[i - 1];
    if (x <= x1) return table[i - 1][col] + ((x - x0) / (x1 - x0)) * (table[i][col] - table[i - 1][col]);
  }
  return table[table.length - 1][col];
}
export const gangwayWidth = (berths, accessible = false) => GANGWAY_WIDTH.find(([n]) => berths <= n)[accessible ? 2 : 1];
/** Primary walkway clear width (Table 3.3), never less than the gangway's clear width (Cl 3.5.2). */
export const walkwayWidth = (length, accessible = false, gangway = 0) =>
  Math.max(gangway, accessible ? WALKWAY.accessible.primary : length > 200 ? WALKWAY.general.primaryOver200 : WALKWAY.general.primary);

// ---------------------------------------------------------------- more piles

/**
 * Hot-rolled universal columns used as H-piles, AS/NZS 3679.1 Grade 300 (mill dimensions, mm).
 * Properties are computed from the plates (root fillets in the area only), which sits a little under
 * the catalogue values. Confirm against the mill's current tables.
 */
export const H_SECTIONS = [
  ["150UC23.4", 152, 152, 6.8, 6.1, 8.9], ["150UC30.0", 158, 153, 9.4, 6.6, 8.9], ["150UC37.2", 162, 154, 11.5, 8.1, 8.9],
  ["200UC46.2", 203, 203, 11.0, 7.3, 11.4], ["200UC52.2", 206, 204, 12.5, 8.0, 11.4], ["200UC59.5", 210, 205, 14.2, 9.3, 11.4],
  ["250UC72.9", 254, 254, 14.2, 8.6, 12.7], ["250UC89.5", 260, 256, 17.3, 10.5, 12.7],
  ["310UC96.8", 308, 305, 15.4, 9.9, 16.5], ["310UC118", 315, 307, 18.7, 11.9, 16.5], ["310UC137", 321, 309, 21.7, 13.8, 16.5], ["310UC158", 327, 311, 25.0, 15.7, 16.5],
].map(([name, d, bf, tf, tw, r1]) => ({ name, d, bf, tf, tw, r1 }));
/** AS/NZS 3679.1 Grade 300 yield stress by flange thickness. */
export const H_GRADE = {
  name: "Grade 300 (AS/NZS 3679.1)", fy: (t) => (t <= 11 ? 320 : t <= 17 ? 300 : 280), fu: 440,
  src: "AS/NZS 3679.1 Table 2 (Grade 300); AS 4100 Table 5.2, Cl 5.2, 5.6.1, 5.11", check: true,
};
/**
 * Filament-wound glass FRP pile tubes (no Australian Standard). Supplier's characteristic values
 * replace Ff, Fs and E. φ 0.65 (fibre rupture) and λ 0.8 (time effect) from the ASCE Pre-Standard for
 * LRFD of Pultruded FRP Structures (2010) Cl 1.3, 2.3; environmental factor CE 0.7 for glass fibre in
 * water (ACI 440.1R-15 Table 6.2); wall buckling σcr = 0.3 E t / R (0.605 classical × 0.5 knock-down).
 */
export const FRP = {
  Ff: 350, Fs: 60, E: 25000, phi: 0.65, lambda: 0.8, CE: 0.7, buckle: 0.3, density: 1.9,
  sizes: [[273, 10], [324, 12], [356, 12], [406, 12.7], [457, 16], [508, 16], [610, 19], [762, 22]],
  src: "ASCE Pre-Standard for LRFD of Pultruded FRP Structures (2010); ACI 440.1R-15 Table 6.2 (CE); supplier's tested values", check: true,
};
/** Concrete-filled steel tubes: plastic stress distribution, local buckling limit and effective stiffness. */
export const CFST = {
  src: "AS/NZS 2327:2017 Section 6 (composite sections, plastic stress distribution, φ 0.9); EN 1994-1-1 Cl 6.7.3.2, Table 6.3 (d/t ≤ 90·235/fy), Cl 6.7.3.3 (Ke 0.6)", check: true,
};

// ---------------------------------------------------------------- more moorings

/** Helical (screw) anchors, individual bearing method. Helix sizes (m), galvanised CHS shafts [d, t] mm. */
export const SCREW = {
  helix: [0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.75], shafts: [[89, 5], [114.3, 6], [139.7, 6.5], [168.3, 7.1], [219.1, 8.2]], minDepth: 1.5, maxDepth: 10,
  src: "Helical anchors, individual bearing method (Perko 2009, Helical Piles, Ch 5; Nq after Vesic); φg per AS 2159 Cl 4.3.2", check: true,
};
/** Drag-embedment anchors: holding capacity / weight in air for high-holding-power anchors (NAVFAC DM-26.6 order of magnitude). */
export const DRAG = {
  efficiency: { sand: 15, clay: 10 }, fos: 1.5, sizes: [25, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000, 3000],
  src: "Drag-embedment anchor: holding ≈ efficiency × weight (NAVFAC DM-26.6 / manufacturer's curves), FOS 1.5 static", check: true,
};
/**
 * Elastic mooring lines (rubber or composite hawser elements, as made by several suppliers): working load
 * at the rated working elongation, taken as linear. Pretension at LAT and the slope of the line at LAT
 * are project choices.
 */
export const ELASTIC = {
  sizes: [5, 10, 15, 20, 30, 40, 60, 80, 100], strain: 0.6, pretension: 0.05, tideShare: 0.3, perLine: 6, offset: 1.0,
  src: "Elastic mooring line elements: supplier's rated working load at the rated elongation (linear), project criteria for pretension and sway", check: true,
};
/** Hinged mooring arms (struts) to a quay wall: cold-formed C350 CHS, hinged with horizontal pins both ends. */
export const ARMS = {
  sizes: [[114.3, 6.0], [139.7, 6.0], [168.3, 7.1], [219.1, 8.2], [273.1, 9.3], [323.9, 9.5], [355.6, 9.5], [406.4, 9.5], [457, 12.7]],
  maxAngle: 30, plan: 30,
  src: "AS 4100 Cl 6.3.3, 7.2, 8.4 (pinned strut, le = L); arm slope at the extreme levels ≤ 30° (project criterion)", check: true,
};
/** Steel tube floats tried for steel tube pontoons, lightest first (outside diameter, m). */
export const STEEL_TUBES = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.4];

// ---------------------------------------------------------------- uses

/**
 * What the pontoon is for. Marina berths and rowing / launching pontoons are AS 3962's own; the rest
 * are outside its scope and use these criteria (project criteria, confirm with the owner or operator):
 *   ferry   passenger ferry landing: crowd 5.0 kPa (AS/NZS 1170.1 Table 3.1, C5 areas subject to
 *           crowds) as the flotation and live load, stability load ⅔ of it on half the width (the
 *           AS 3962 Table 4.1 ratio, 2.0/3.0); the ferry lies alongside
 *   jetski  personal watercraft on drive-on ports: the craft sits on its port, AS 3962 loads otherwise
 *   work    work or service pontoon: the owner's deck load (default 5.0 kPa) and a 10 kN point load
 *           (trolley or pallet), stability load ⅔ of the deck load on half the width
 */
export const USES = {
  marina: { name: "Marina berths", src: "AS 3962" },
  launching: { name: "Rowing / launching", src: "AS 3962 Cl 4.13.2.2" },
  ferry: { name: "Ferry / passenger landing", crowd: 5.0, point: 4.5, stabilityShare: 2 / 3, berthing: 0.4, alongside: true, src: "AS/NZS 1170.1 Table 3.1 (C5 crowds, 5.0 kPa); stability ⅔ of it on half the width (AS 3962 Table 4.1 ratio); berthing 0.4 m/s (project criterion)", check: true },
  jetski: { name: "Jet ski dock", L: 3.5, beam: 1.25, draught: 0.35, disp: 0.45, windHead: 1.2, windBeam: 3.0, portGap: 0.6, src: "Personal watercraft on drive-on ports (typical 3.5 m craft, 450 kg with fuel); AS 3962 loads", check: true },
  work: { name: "Work / service pontoon", udl: 5.0, point: 10.0, stabilityShare: 2 / 3, alongside: true, src: "Owner's deck loads (default 5.0 kPa and 10 kN, AS/NZS 1170.1 Table 3.1 storage and plant areas); stability ⅔ of the deck load on half the width (AS 3962 Table 4.1 ratio)", check: true },
};
export const useOf = (p) => USES[p.design?.use] ? p.design.use : "marina";
/** Flotation and stability loads (kPa) for the use. */
export function floatLoads(p) {
  const u = useOf(p), acc = FLOTATION[p.access] || FLOTATION.unrestricted;
  if (u === "ferry") { const q = +p.design.crowd || USES.ferry.crowd; return { flotation: q, stability: q * USES.ferry.stabilityShare, src: USES.ferry.src }; }
  if (u === "work") { const q = +p.design.workUdl || USES.work.udl; return { flotation: Math.max(q, acc.flotation), stability: Math.max(q * USES.work.stabilityShare, acc.stability), src: USES.work.src }; }
  return { ...acc, src: FLOTATION.src };
}
/** Deck live load for the structure (kPa, kN). */
export function deckLive(p) {
  const u = useOf(p);
  if (u === "ferry") return { udl: +p.design.crowd || USES.ferry.crowd, point: USES.ferry.point, src: USES.ferry.src };
  if (u === "work") return { udl: Math.max(DECK_LIVE.udl, +p.design.workUdl || USES.work.udl), point: Math.max(DECK_LIVE.point, +p.design.workPoint || USES.work.point), src: USES.work.src };
  return DECK_LIVE;
}
/** Steel box depths tried, shallowest first (m). */
export const STEEL_BOX_DEPTHS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.2, 1.4, 1.6];

/**
 * Aluminium alloys for gangways and frames: unwelded and welded (heat-affected zone) strengths (MPa).
 * 6061-T6, 6063-T6, 6351-T6 and 5083-H111 follow AS/NZS 1664.1 Table 3.3(A) (the Aluminum Association
 * values it adopts); 6082-T6 is not in AS/NZS 1664.1, so its EN 1999-1-1 Table 3.2b values (fo, fu and the
 * HAZ values) are used in the AS/NZS 1664.1 formulas. 5083 is not heat-treated: the non-aged buckling
 * formulas apply and its compressive yield (145 MPa) is used for yield as well.
 */
export const ALLOYS = {
  "6061-T6": { fty: 240, ftu: 260, fsy: 140, fsu: 165, ftyw: 105, ftuw: 165, fcyw: 105, fsuw: 100, aged: true, name: "6061-T6" },
  "6063-T6": { fty: 170, ftu: 205, fsy: 99, fsu: 125, ftyw: 75, ftuw: 115, fcyw: 75, fsuw: 70, aged: true, name: "6063-T6" },
  "6351-T6": { fty: 255, ftu: 290, fsy: 150, fsu: 185, ftyw: 105, ftuw: 165, fcyw: 105, fsuw: 100, aged: true, name: "6351-T6" },
  "6082-T6": { fty: 260, ftu: 310, fsy: 150, fsu: 185, ftyw: 125, ftuw: 185, fcyw: 125, fsuw: 110, aged: true, name: "6082-T6 (EN 1999-1-1 values)" },
  "5083-H111": { fty: 145, ftu: 275, fsy: 95, fsu: 165, ftyw: 110, ftuw: 270, fcyw: 110, fsuw: 160, aged: false, name: "5083-H111" },
  src: "AS/NZS 1664.1 Table 3.3(A); EN 1999-1-1 Table 3.2b for 6082-T6", check: true,
};
/** Use an alloy's strengths for the aluminium calculations that follow; returns the one it replaced. */
export function setAlloy(key) {
  const prev = ALUMINIUM.alloy || "6061-T6", a = ALLOYS[key] || ALLOYS["6061-T6"];
  Object.assign(ALUMINIUM, { fty: a.fty, ftu: a.ftu, fsy: a.fsy, fsu: a.fsu, ftyw: a.ftyw, ftuw: a.ftuw, fcyw: a.fcyw, fsuw: a.fsuw, aged: a.aged, name: a.name, alloy: ALLOYS[key] ? key : "6061-T6" });
  return prev;
}
/** Beam gangways: chosen automatically up to this span (m) when they pass; trusses beyond. */
export const GANGWAY_BEAM = { autoSpan: 8.0, src: "Project choice: simply supported stringer gangway for short spans" };
