// One shape for every design check, so the Report, the tests and the export read them alike.
const fx = (v, d = 2) => (Number.isFinite(v) ? (+v.toFixed(d)).toString() : "–");
export { fx };
export const mm = (m) => `${Math.round(m * 1000)} mm`;

export function check(group, name, value, limit, { unit = "", sense = "max", src = "", working = [], note = "", key } = {}) {
  let ratio = null, pass = true;
  if (limit !== null && limit !== undefined && Number.isFinite(value)) {
    if (sense === "max") { ratio = limit > 0 ? value / limit : value > 0 ? Infinity : 0; pass = value <= limit * (1 + 1e-9); }
    else { ratio = value > 0 ? limit / value : Infinity; pass = value >= limit * (1 - 1e-9); }
  } else if (!Number.isFinite(value)) pass = false;
  return { key: key || `${group}:${name}`, group, name, value, limit, unit, sense, ratio, pass, src, working, note };
}
