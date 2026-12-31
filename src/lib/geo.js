// ============================================================
//  On-course math — all local, zero API at runtime.
// ============================================================

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

export function yardsBetween(a, b) {
  if (!a || !b) return null;
  const la1 = rad(a.latitude), la2 = rad(b.latitude);
  const h = Math.sin((la2 - la1) / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h)) * 1.09361;
}

export function bearingBetween(a, b) {
  const la1 = rad(a.latitude), la2 = rad(b.latitude), dl = rad(b.longitude - a.longitude);
  const y = Math.sin(dl) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Fit pixel -> lat/long from the map's anchor points (tee + green F/C/B).
// Similarity transform (scale, rotation, translation) via Procrustes on a
// locally-flat projection around the anchors' centroid.
export function fitPixelToGeo(anchors) {
  const pts = (anchors || []).filter((p) => p &&
    Number.isFinite(p.x) && Number.isFinite(p.y) &&
    Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
  if (pts.length < 2) return null;
  const lat0 = pts.reduce((a, p) => a + p.latitude, 0) / pts.length;
  const lon0 = pts.reduce((a, p) => a + p.longitude, 0) / pts.length;
  const mPerLat = 111320, mPerLon = 111320 * Math.cos(rad(lat0));
  const P = pts.map((p) => [p.x, p.y]);
  const G = pts.map((p) => [(p.longitude - lon0) * mPerLon, (p.latitude - lat0) * mPerLat]);
  const mean = (A) => A.reduce((a, v) => [a[0] + v[0], a[1] + v[1]], [0, 0]).map((v) => v / A.length);
  const mp = mean(P), mg = mean(G);
  let sxx = 0, sxy = 0, syx = 0, syy = 0, norm = 0;
  for (let i = 0; i < P.length; i++) {
    const px = P[i][0] - mp[0], py = P[i][1] - mp[1];
    const gx = G[i][0] - mg[0], gy = G[i][1] - mg[1];
    sxx += px * gx; sxy += px * gy; syx += py * gx; syy += py * gy;
    norm += px * px + py * py;
  }
  if (!norm) return null;
  const a = (sxx + syy) / norm, b = (sxy - syx) / norm; // rotation+scale complex (a+bi)
  return {
    toGeo(x, y) {
      const px = x - mp[0], py = y - mp[1];
      const gx = a * px - b * py + mg[0];
      const gy = b * px + a * py + mg[1];
      return { latitude: lat0 + gy / mPerLat, longitude: lon0 + gx / mPerLon };
    },
    toPixel(lat, lon) {
      const gx = (lon - lon0) * mPerLon - mg[0];
      const gy = (lat - lat0) * mPerLat - mg[1];
      const det = a * a + b * b;
      if (!det) return null;
      return { x: (a * gx + b * gy) / det + mp[0], y: (-b * gx + a * gy) / det + mp[1] };
    },
  };
}

// Plays-like: a deliberately simple wind model, labelled as approximate.
// Headwind ~1%/mph, tailwind ~0.5%/mph (head hurts about twice what tail helps).
export function playsLike(distanceYds, windMph, windFromDeg, shotBearingDeg) {
  if (!Number.isFinite(distanceYds)) return null;
  if (!Number.isFinite(windMph) || !Number.isFinite(windFromDeg) || !Number.isFinite(shotBearingDeg))
    return { yards: Math.round(distanceYds), head: 0 };
  const head = windMph * Math.cos(rad(windFromDeg - shotBearingDeg)); // + = into you
  const factor = head >= 0 ? 1 + 0.01 * head : 1 + 0.005 * head;
  return { yards: Math.round(distanceYds * factor), head: Math.round(head) };
}

// Pull a per-hole wind out of whatever shape get_round_wind returns.
export function windForHole(wind, hole) {
  if (!wind) return null;
  const list = wind.holes || wind.byHole || wind.perHole || null;
  const pick = Array.isArray(list) ? list.find((w) => Number(w.hole ?? w.number) === hole) : null;
  const w = pick || wind.now || wind.current || wind;
  const speed = Number(w.speedMph ?? w.speed_mph ?? w.windSpeedMph ?? w.speed ?? w.windSpeed);
  const dir = Number(w.directionDeg ?? w.direction_deg ?? w.fromDeg ?? w.direction ?? w.windDirection);
  if (!Number.isFinite(speed)) return null;
  return { speedMph: Math.round(speed), fromDeg: Number.isFinite(dir) ? dir : null,
           compass: w.compass || w.directionCompass || null };
}
