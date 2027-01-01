// ============================================================
//  Putt physics — a ball rolled on the real lidar heightfield.
//  The line players see is not drawn, it is SOLVED: we shoot
//  putts (aim × pace) until one dies into the cup, and show
//  that roll. All local, all free.
// ============================================================

const G = 9.81;
const CUP_R = 0.054;      // regulation cup radius, metres
const CAPTURE_V = 1.3;    // max speed the cup still swallows, m/s

// Stimp (feet) -> rolling deceleration (m/s^2): a ball at 1.83 m/s rolls
// S feet on a stimpmeter, so a = v^2 / 2d.
export const stimpDecel = (stimpFt) => (1.83 * 1.83) / (2 * stimpFt * 0.3048);

// Build metre-space helpers over the grid (from greenGrid).
function metricsOf(grid) {
  const spanX = grid.cellM.x * (grid.cols - 1);
  const spanY = grid.cellM.y * (grid.rows - 1);
  const h = (x, y) => {
    const hu = grid.heightAtUV(Math.min(1, Math.max(0, x / spanX)), Math.min(1, Math.max(0, y / spanY)));
    return (hu ?? 0) / 100; // metres
  };
  const grad = (x, y) => {
    const e = 0.4;
    return { gx: (h(x + e, y) - h(x - e, y)) / (2 * e), gy: (h(x, y + e) - h(x, y - e)) / (2 * e) };
  };
  return { spanX, spanY, h, grad };
}

// Roll one putt. Returns { path: [{x,y,t}], holed, rest:{x,y} }.
export function rollPutt(grid, ballUV, cupUV, aimRad, v0, stimpFt = 10) {
  const m = metricsOf(grid);
  const decel = stimpDecel(stimpFt);
  const cup = { x: cupUV.u * m.spanX, y: cupUV.v * m.spanY };
  let x = ballUV.u * m.spanX, y = ballUV.v * m.spanY;
  let vx = Math.cos(aimRad) * v0, vy = Math.sin(aimRad) * v0;
  const dt = 0.02;
  const path = [{ x, y, t: 0 }];
  for (let i = 1; i < 700; i++) {
    const sp = Math.hypot(vx, vy);
    if (sp < 0.12) break;
    const { gx, gy } = m.grad(x, y);
    const ax = -G * gx - decel * (vx / sp);
    const ay = -G * gy - decel * (vy / sp);
    vx += ax * dt; vy += ay * dt;
    x += vx * dt; y += vy * dt;
    if (x < -1 || y < -1 || x > m.spanX + 1 || y > m.spanY + 1) break;
    if (i % 2 === 0) path.push({ x, y, t: i * dt });
    // cup check on the SEGMENT travelled this step, so fast rolls can't step over it
    const px = x - vx * dt, py = y - vy * dt;
    const ddx = x - px, ddy = y - py;
    const L2 = ddx * ddx + ddy * ddy;
    const tt = L2 ? Math.max(0, Math.min(1, ((cup.x - px) * ddx + (cup.y - py) * ddy) / L2)) : 0;
    const dc = Math.hypot(px + tt * ddx - cup.x, py + tt * ddy - cup.y);
    if (dc < CUP_R + 0.015 && Math.hypot(vx, vy) < CAPTURE_V) {
      path.push({ x: cup.x, y: cup.y, t: i * dt + dt });
      return { path, holed: true, rest: { x: cup.x, y: cup.y }, spanX: m.spanX, spanY: m.spanY };
    }
  }
  return { path, holed: false, rest: { x, y }, spanX: m.spanX, spanY: m.spanY };
}

// Find the putt that holes: sweep aim around the straight line and pace
// around "just past the hole", preferring the gentlest make (the die putt).
export function solvePutt(grid, ballUV, cupUV, stimpFt = 10) {
  const m = metricsOf(grid);
  const bx = ballUV.u * m.spanX, by = ballUV.v * m.spanY;
  const cx = cupUV.u * m.spanX, cy = cupUV.v * m.spanY;
  const dist = Math.hypot(cx - bx, cy - by);
  if (dist < 0.05) return null;
  const straight = Math.atan2(cy - by, cx - bx);
  const decel = stimpDecel(stimpFt);
  const vFlat = Math.sqrt(2 * decel * (dist + 0.35)); // dies just past, flat green

  let best = null, bestClose = null;
  for (let vi = 0; vi < 16; vi++) {
    const v0 = vFlat * (0.8 + vi * 0.08);
    for (let ai = 0; ai < 37; ai++) {
      const off = (ai - 18) * (2.6 * Math.PI / 180);
      const r = rollPutt(grid, ballUV, cupUV, straight + off, v0, stimpFt);
      if (r.holed) {
        if (!best || v0 < best.v0) best = { ...r, v0, aimOffDeg: off * 180 / Math.PI };
      } else {
        const miss = Math.hypot(r.rest.x - cx, r.rest.y - cy);
        if (!bestClose || miss < bestClose.miss) bestClose = { ...r, v0, aimOffDeg: off * 180 / Math.PI, miss };
      }
    }
    if (best) break; // gentlest pace that holes, found
  }
  // refine around the nearest miss: fine aim and pace around it
  if (!best && bestClose) {
    for (let vi = -4; vi <= 4 && !best; vi++) {
      const v0 = bestClose.v0 * (1 + vi * 0.025);
      for (let ai = -6; ai <= 6; ai++) {
        const off = (bestClose.aimOffDeg + ai * 0.45) * Math.PI / 180;
        const r = rollPutt(grid, ballUV, cupUV, straight + off, v0, stimpFt);
        if (r.holed) { best = { ...r, v0, aimOffDeg: off * 180 / Math.PI }; break; }
        const miss = Math.hypot(r.rest.x - cx, r.rest.y - cy);
        if (miss < bestClose.miss) bestClose = { ...r, v0, aimOffDeg: off * 180 / Math.PI, miss };
      }
    }
  }
  const pick = best || bestClose;
  if (!pick) return null;
  // apex break in feet, for the header
  let apex = 0;
  for (const p of pick.path) {
    const t = ((p.x - bx) * (cx - bx) + (p.y - by) * (cy - by)) / (dist * dist);
    const px = bx + t * (cx - bx), py = by + t * (cy - by);
    apex = Math.max(apex, Math.hypot(p.x - px, p.y - py));
  }
  return {
    holed: !!best,
    v0: pick.v0,
    aimOffDeg: Math.round(pick.aimOffDeg * 10) / 10,
    breakFt: Math.round(apex * 3.28084 * 10) / 10,
    points: pick.path.map((p) => ({ u: p.x / m.spanX, v: p.y / m.spanY, t: p.t })),
    duration: pick.path[pick.path.length - 1].t,
  };
}
