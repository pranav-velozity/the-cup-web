// ============================================================
//  Green math — everything computes client-side from the lidar
//  height grid (heightsCm[row][col], GPS corners, green mask).
//  Zero API per putt.
// ============================================================

// Build a sampler from the pack's grid.
export function greenGrid(data) {
  const g = data?.grid;
  if (!g || !Array.isArray(g.heightsCm) || !g.cornersLngLat) return null;
  const rows = g.heightsCm.length;
  const cols = g.heightsCm[0]?.length || 0;
  if (!rows || !cols) return null;
  const c = g.cornersLngLat; // nw, ne, se, sw as [lng, lat]
  const mask = Array.isArray(g.greenMask) ? g.greenMask : null;

  // lat/lng -> fractional grid coords (u across columns, v down rows).
  // The grid is a parallelogram spanned by the corners; invert bilinearly
  // (affine is exact for lidar tiles, which are axis-aligned parallelograms).
  const ax = c.nw[0], ay = c.nw[1];
  const bx = c.ne[0] - ax, by = c.ne[1] - ay;   // u axis (columns)
  const dx = c.sw[0] - ax, dy = c.sw[1] - ay;   // v axis (rows)
  const det = bx * dy - by * dx;
  const toUV = (lat, lng) => {
    if (!det) return null;
    const px = lng - ax, py = lat - ay;
    return { u: (px * dy - py * dx) / det, v: (bx * py - by * px) / det };
  };
  const toLngLat = (u, v) => ({ longitude: ax + u * bx + v * dx, latitude: ay + u * by + v * dy });

  const heightAtCell = (r, col) => {
    const rr = Math.min(rows - 1, Math.max(0, r));
    const cc = Math.min(cols - 1, Math.max(0, col));
    const h = g.heightsCm[rr][cc];
    return Number.isFinite(Number(h)) ? Number(h) : null;
  };
  const onGreenCell = (r, col) =>
    !mask ? true : (mask[Math.min(rows - 1, Math.max(0, r))]?.[Math.min(cols - 1, Math.max(0, col))] === "1");

  // Bilinear height at fractional grid coords (cm).
  const heightAtUV = (u, v) => {
    const x = u * (cols - 1), y = v * (rows - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const h00 = heightAtCell(y0, x0), h10 = heightAtCell(y0, x0 + 1);
    const h01 = heightAtCell(y0 + 1, x0), h11 = heightAtCell(y0 + 1, x0 + 1);
    if ([h00, h10, h01, h11].some((h) => h == null)) return h00 ?? h10 ?? h01 ?? h11;
    return h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy;
  };

  const cellM = { x: Number(g.cellSizeM?.east) || 0.75, y: Number(g.cellSizeM?.north) || 0.75 };
  return { rows, cols, toUV, toLngLat, heightAtCell, heightAtUV, onGreenCell, cellM,
           outline: data.outline, reliefFt: Number(data.reliefOnGreenFt) || null,
           slopeSummary: data.slopeSummary || null };
}

// Is a GPS fix on (or within ~buffer of) the green outline?
export function onGreen(outline, pos, bufferDeg = 0.00004) {
  const ring = outline?.coordinates?.[0];
  if (!Array.isArray(ring) || !pos) return false;
  const x = pos.longitude, y = pos.latitude;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  if (inside) return true;
  // near-miss buffer: GPS wobbles a few metres
  return ring.some(([lx, ly]) => Math.abs(lx - x) < bufferDeg * 1.3 && Math.abs(ly - y) < bufferDeg);
}

// Read a putt: ball -> pin in grid space. Returns distances, grade, and the
// polyline (grid-fraction points) bent by cross-slope — a read, not physics.
export function readPutt(grid, ball, pin) {
  if (!grid || !ball || !pin) return null;
  const a = grid.toUV(ball.latitude, ball.longitude);
  const b = grid.toUV(pin.latitude, pin.longitude);
  if (!a || !b) return null;
  const N = 24;
  const hm = (uv) => grid.heightAtUV(Math.min(1, Math.max(0, uv.u)), Math.min(1, Math.max(0, uv.v)));
  const h0 = hm(a), h1 = hm(b);
  if (h0 == null || h1 == null) return null;

  // metres per unit of u/v
  const spanXm = grid.cellM.x * (grid.cols - 1);
  const spanYm = grid.cellM.y * (grid.rows - 1);
  const du = b.u - a.u, dv = b.v - a.v;
  const distM = Math.hypot(du * spanXm, dv * spanYm);
  if (!distM) return null;

  // unit vectors along/perpendicular to the putt, in uv space scaled to metres
  const alongM = { x: (du * spanXm) / distM, y: (dv * spanYm) / distM };
  const perpM = { x: -alongM.y, y: alongM.x };

  const pts = [];
  let bend = 0, maxSide = 0, side = 0;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const u = a.u + du * t, v = a.v + dv * t;
    // sample heights a metre either side of the line to get cross-slope
    const offU = (perpM.x * 1) / spanXm, offV = (perpM.y * 1) / spanYm;
    const hL = hm({ u: u - offU, v: v - offV });
    const hR = hm({ u: u + offU, v: v + offV });
    const hC = hm({ u, v });
    const sideSlope = hL != null && hR != null ? (hL - hR) / 2 / 100 : 0; // m per m, + = high side left
    side = sideSlope;
    maxSide = Math.abs(sideSlope) > Math.abs(maxSide) ? sideSlope : maxSide;
    // accumulate a visual bend toward the low side (scaled for readability)
    if (i > 0) bend += sideSlope * (distM / N) * 2.2;
    const ahead = hm({ u: u + (alongM.x * 0.5) / spanXm, v: v + (alongM.y * 0.5) / spanYm });
    const gradeAlong = ahead != null && hC != null ? (ahead - hC) / 0.5 / 100 : 0; // + = uphill toward pin
    pts.push({ u, v, bendM: bend, gradeAlong });
  }
  // re-express bend as offset uv; fade it to zero at the cup
  const points = pts.map((p, i) => {
    const fade = 1 - (i / N) * (i / N);
    const off = p.bendM * fade;
    return { u: p.u + (perpM.x * off) / spanXm, v: p.v + (perpM.y * off) / spanYm, gradeAlong: p.gradeAlong };
  });

  const distFt = distM * 3.28084;
  const dH = (h1 - h0) / 100; // m
  return {
    distanceFt: Math.round(distFt * 10) / 10,
    elevationChangeFt: Math.round(dH * 3.28084 * 10) / 10,
    gradePercent: Math.round((dH / distM) * 1000) / 10,
    slope: dH > 0.03 ? "uphill" : dH < -0.03 ? "downhill" : "flat",
    breaks: maxSide > 0.005 ? "left" : maxSide < -0.005 ? "right" : "straight",
    points,
  };
}


// Contour segments at a height level, via marching squares on the cell grid.
// Returns segments in grid-fraction coords [{x1,y1,x2,y2}].
export function contourSegments(grid, levelCm) {
  const segs = [];
  const { rows, cols } = grid;
  const H = (r, c) => grid.heightAtCell(r, c);
  const fx = (c) => c / (cols - 1), fy = (r) => r / (rows - 1);
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      if (!grid.onGreenCell(r, c) && !grid.onGreenCell(r + 1, c + 1)) continue;
      const tl = H(r, c), tr = H(r, c + 1), br = H(r + 1, c + 1), bl = H(r + 1, c);
      if ([tl, tr, br, bl].some((h) => h == null)) continue;
      let idx = 0;
      if (tl >= levelCm) idx |= 8;
      if (tr >= levelCm) idx |= 4;
      if (br >= levelCm) idx |= 2;
      if (bl >= levelCm) idx |= 1;
      if (idx === 0 || idx === 15) continue;
      const t = (a, b) => (b === a ? 0.5 : (levelCm - a) / (b - a));
      // edge midpoints (interpolated) in fraction space
      const top = { x: fx(c + t(tl, tr)), y: fy(r) };
      const right = { x: fx(c + 1), y: fy(r + t(tr, br)) };
      const bottom = { x: fx(c + t(bl, br)), y: fy(r + 1) };
      const left = { x: fx(c), y: fy(r + t(tl, bl)) };
      const CASES = { 1:[[left,bottom]], 2:[[bottom,right]], 3:[[left,right]], 4:[[top,right]],
        5:[[top,left],[bottom,right]], 6:[[top,bottom]], 7:[[top,left]], 8:[[top,left]],
        9:[[top,bottom]], 10:[[top,right],[left,bottom]], 11:[[top,right]], 12:[[left,right]],
        13:[[bottom,right]], 14:[[left,bottom]] };
      for (const [a, b] of CASES[idx] || [])
        segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
  }
  return segs;
}

// Downhill arrows + slope labels on a sparse lattice.
// Returns [{u, v, dirU, dirV, slopePct}] in grid fractions; dir points downhill.
export function fallField(grid, step = 3) {
  const out = [];
  const { rows, cols, cellM } = grid;
  for (let r = 1; r < rows - 1; r += step) {
    for (let c = 1; c < cols - 1; c += step) {
      if (!grid.onGreenCell(r, c)) continue;
      const hx1 = grid.heightAtCell(r, c - 1), hx2 = grid.heightAtCell(r, c + 1);
      const hy1 = grid.heightAtCell(r - 1, c), hy2 = grid.heightAtCell(r + 1, c);
      if ([hx1, hx2, hy1, hy2].some((h) => h == null)) continue;
      const gx = (hx2 - hx1) / 2 / 100 / cellM.x;  // m/m, + = rises eastward(+u)
      const gy = (hy2 - hy1) / 2 / 100 / cellM.y;
      const mag = Math.hypot(gx, gy);
      if (mag < 0.004) { out.push({ u: c / (cols - 1), v: r / (rows - 1), dirU: 0, dirV: 0, slopePct: 0 }); continue; }
      out.push({ u: c / (cols - 1), v: r / (rows - 1),
        dirU: -gx / mag, dirV: -gy / mag, slopePct: Math.round(mag * 1000) / 10 });
    }
  }
  return out;
}

// The green's shape, oriented to the approach: how deep it plays, how wide
// it gets, where the widest cross-section sits, and where the fairway
// enters. approachDeg is the compass bearing you walk in on.
export function greenDims(grid, approachDeg) {
  if (!grid) return null;
  const b = (((Number(approachDeg) || 0) % 360) * Math.PI) / 180;
  const d = { x: Math.sin(b), y: -Math.cos(b) };  // along the approach (x east, y south)
  const p = { x: Math.cos(b), y: Math.sin(b) };   // across it
  const sx = grid.cellM.x, sy = grid.cellM.y;
  const pts = [];
  let smin = Infinity, smax = -Infinity, wmin = Infinity, wmax = -Infinity, sSum = 0, wSum = 0;
  for (let r = 0; r < grid.rows; r++)
    for (let c = 0; c < grid.cols; c++) {
      if (!grid.onGreenCell(r, c)) continue;
      const mx = c * sx, my = r * sy;
      const s = mx * d.x + my * d.y, w = mx * p.x + my * p.y;
      pts.push({ s, w });
      if (s < smin) smin = s;
      if (s > smax) smax = s;
      if (w < wmin) wmin = w;
      if (w > wmax) wmax = w;
      sSum += s; wSum += w;
    }
  if (!pts.length || smax - smin < 1) return null;
  const BINS = 36, span = smax - smin;
  const bins = Array.from({ length: BINS }, () => ({ lo: Infinity, hi: -Infinity, n: 0 }));
  for (const q of pts) {
    const i = Math.min(BINS - 1, Math.floor(((q.s - smin) / span) * BINS));
    const bin = bins[i];
    if (q.w < bin.lo) bin.lo = q.w;
    if (q.w > bin.hi) bin.hi = q.w;
    bin.n++;
  }
  let best = -1, bw = 0;
  bins.forEach((bin, i) => {
    if (bin.n > 2 && bin.hi - bin.lo > bw) { bw = bin.hi - bin.lo; best = i; }
  });
  if (best < 0) return null;
  const spanX = sx * (grid.cols - 1), spanY = sy * (grid.rows - 1);
  const toUV = (s, w) => ({ u: (d.x * s + p.x * w) / spanX, v: (d.y * s + p.y * w) / spanY });
  const sStar = smin + ((best + 0.5) / BINS) * span;
  // the depth chord runs front-to-back through the widest point, so the two
  // measures cross exactly where the green is widest
  const wStar = (bins[best].lo + bins[best].hi) / 2;
  let sLo = Infinity, sHi = -Infinity;
  for (const q of pts) {
    if (Math.abs(q.w - wStar) <= Math.max(sx, sy)) {
      if (q.s < sLo) sLo = q.s;
      if (q.s > sHi) sHi = q.s;
    }
  }
  if (!isFinite(sLo)) { sLo = smin; sHi = smax; }
  // the fairway entry: the middle of the front edge, half a cell behind it
  const front = pts.filter((q) => q.s < smin + Math.max(sx, sy) * 1.6);
  const frontW = front.reduce((a, q) => a + q.w, 0) / (front.length || 1);
  return {
    depthYds: Math.round((sHi - sLo) * 1.09361),
    widthYds: Math.round(bw * 1.09361),
    lineA: toUV(sStar, bins[best].lo),
    lineB: toUV(sStar, bins[best].hi),
    entryUV: toUV(smin - 1.2, frontW),
    centerUV: toUV(sSum / pts.length, wSum / pts.length),
    depthA: toUV(sLo, wStar),
    depthB: toUV(sHi, wStar),
    approachRad: b,
  };
}

// "pin is back left" spoken on the tee -> a real spot on this green:
// 25/50/75% along the front-to-back chord, pushed halfway toward the edge.
export function pinZoneUV(grid, approachDeg, zone) {
  const dims = greenDims(grid, approachDeg);
  if (!dims) return null;
  const lerp = (A, B, k) => ({ u: A.u + (B.u - A.u) * k, v: A.v + (B.v - A.v) * k });
  const depthK = zone?.depth === "front" ? 0.25 : zone?.depth === "back" ? 0.75 : 0.5;
  const base = lerp(dims.depthA, dims.depthB, depthK);
  const sideK = zone?.side === "left" ? -0.5 : zone?.side === "right" ? 0.5 : 0;
  const half = { u: (dims.lineB.u - dims.lineA.u) / 2, v: (dims.lineB.v - dims.lineA.v) / 2 };
  return { u: base.u + half.u * sideK, v: base.v + half.v * sideK };
}

// The flag's own numbers: green in front of and behind the pin along the
// approach, and how wide the green is at the pin's section.
export function pinDims(grid, approachDeg, pinUV) {
  if (!grid || !pinUV) return null;
  const b = (((Number(approachDeg) || 0) % 360) * Math.PI) / 180;
  const d = { x: Math.sin(b), y: -Math.cos(b) };
  const p = { x: Math.cos(b), y: Math.sin(b) };
  const sx = grid.cellM.x, sy = grid.cellM.y;
  const spanX = sx * (grid.cols - 1), spanY = sy * (grid.rows - 1);
  const px2 = pinUV.u * spanX, py2 = pinUV.v * spanY;
  const sPin = px2 * d.x + py2 * d.y, wPin = px2 * p.x + py2 * p.y;
  const tol = Math.max(sx, sy);
  let sLo = Infinity, sHi = -Infinity, wLo = Infinity, wHi = -Infinity;
  for (let r = 0; r < grid.rows; r++)
    for (let c = 0; c < grid.cols; c++) {
      if (!grid.onGreenCell(r, c)) continue;
      const mx = c * sx, my = r * sy;
      const s = mx * d.x + my * d.y, w = mx * p.x + my * p.y;
      if (Math.abs(w - wPin) <= tol) {
        if (s < sLo) sLo = s;
        if (s > sHi) sHi = s;
      }
      if (Math.abs(s - sPin) <= tol) {
        if (w < wLo) wLo = w;
        if (w > wHi) wHi = w;
      }
    }
  if (!isFinite(sLo) || !isFinite(wLo)) return null;
  const toUV = (s, w) => ({ u: (d.x * s + p.x * w) / spanX, v: (d.y * s + p.y * w) / spanY });
  return {
    onYds: Math.max(0, Math.round((sPin - sLo) * 1.09361)),      // green before the flag
    behindYds: Math.max(0, Math.round((sHi - sPin) * 1.09361)),  // green past the flag
    acrossYds: Math.round((wHi - wLo) * 1.09361),                // width at the flag
    frontUV: toUV(sLo, wPin),
    backUV: toUV(sHi, wPin),
    leftUV: toUV(sPin, wLo),
    rightUV: toUV(sPin, wHi),
  };
}
