// Handicap math — mirror of the server's lib/handicap.js so the Entry
// screen can derive net results optimistically offline. Keep in sync.

export function courseHandicap(index, slope, rating, par) {
  const i = Number(index);
  if (!Number.isFinite(i)) return null;
  const s = Number(slope) || 113;
  const r = Number(rating), p = Number(par);
  const adj = Number.isFinite(r) && Number.isFinite(p) ? r - p : 0;
  return Math.round(i * (s / 113) + adj);
}

export function allocateStrokes(ch, si) {
  const out = new Array(18).fill(0);
  const c = Number(ch);
  if (!Number.isFinite(c) || c === 0) return out;
  const order = Array.isArray(si) && si.length === 18 && si.every((x) => Number.isFinite(Number(x)))
    ? si.map(Number)
    : Array.from({ length: 18 }, (_, k) => k + 1);
  if (c > 0) {
    const base = Math.floor(c / 18), extra = c % 18;
    for (let h = 0; h < 18; h++) out[h] = base + (order[h] <= extra ? 1 : 0);
  } else {
    const n = -c, base = Math.floor(n / 18), extra = n % 18;
    for (let h = 0; h < 18; h++) out[h] = -(base + (order[h] > 18 - extra ? 1 : 0));
  }
  return out;
}
