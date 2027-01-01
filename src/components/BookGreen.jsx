import { useEffect, useMemo, useRef, useState } from "react";
import { greenGrid, readPutt, contourSegments, fallField } from "../lib/green.js";

// The green, read like a caddie's book: contour lines traced from the lidar,
// small arrows falling downhill, slope percentages where they matter, a calm
// red/blue wash relative to the cup — and the animated line, ball -> hole.
// All local math; zero API per read. cAddi's own rendering of its own data.
export default function BookGreen({ data, position, pinPos, holeNumber }) {
  const canvasRef = useRef(null);
  const staticRef = useRef(null);   // offscreen: wash + contours + arrows + labels
  const rafRef = useRef(null);
  const [ball, setBall] = useState(null);
  const [pin, setPin] = useState(null);
  const [placing, setPlacing] = useState("ball");
  const grid = useMemo(() => greenGrid(data), [data]);

  useEffect(() => {
    if (!grid || pin) return;
    let u = 0.5, v = 0.5;
    if (pinPos) {
      const [depth, side] = String(pinPos).split("-");
      v = depth === "front" ? 0.72 : depth === "back" ? 0.28 : 0.5;
      u = side === "left" ? 0.3 : side === "right" ? 0.7 : 0.5;
    }
    setPin({ u, v });
  }, [grid, pinPos, pin]);
  useEffect(() => {
    if (!grid || !position) return;
    const uv = grid.toUV(position.latitude, position.longitude);
    if (uv && uv.u >= -0.1 && uv.u <= 1.1 && uv.v >= -0.1 && uv.v <= 1.1)
      setBall((b) => b || { u: Math.min(1, Math.max(0, uv.u)), v: Math.min(1, Math.max(0, uv.v)) });
  }, [grid, position]);

  const read = useMemo(() => {
    if (!grid || !ball || !pin) return null;
    return readPutt(grid, grid.toLngLat(ball.u, ball.v), grid.toLngLat(pin.u, pin.v));
  }, [grid, ball, pin]);

  // ---- static book layers, rendered once per (grid, pin) ----
  const W = 760;
  const H = grid ? Math.round((W * grid.rows) / grid.cols) : 0;
  useEffect(() => {
    if (!grid) return;
    const off = document.createElement("canvas");
    off.width = W; off.height = H;
    const ctx = off.getContext("2d");
    const cw = W / grid.cols, ch = H / grid.rows;

    // 1) paper + the cup-relative wash (kept soft under the linework)
    const pinH = pin ? grid.heightAtUV(pin.u, pin.v) : null;
    let hmin = Infinity, hmax = -Infinity;
    for (let r = 0; r < grid.rows; r++)
      for (let c = 0; c < grid.cols; c++) {
        if (!grid.onGreenCell(r, c)) continue;
        const h = grid.heightAtCell(r, c);
        if (h == null) continue;
        if (h < hmin) hmin = h;
        if (h > hmax) hmax = h;
        const d = pinH != null ? (h - pinH) / 100 : 0;
        let fill;
        if (d > 0.055) fill = `rgba(194,45,59,${Math.min(0.3, 0.08 + d * 0.45)})`;
        else if (d < -0.055) fill = `rgba(58,112,210,${Math.min(0.3, 0.08 - d * 0.45)})`;
        else fill = "rgba(98,160,110,0.16)";
        ctx.fillStyle = "#F4F8F2";
        ctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
        ctx.fillStyle = fill;
        ctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
      }

    // 2) contour lines from the lidar
    const interval = Math.max(3, Math.round((hmax - hmin) / 10)); // ~10 lines
    let li = 0;
    for (let L = hmin + interval; L < hmax; L += interval, li++) {
      ctx.strokeStyle = li % 4 === 3 ? "rgba(34,29,19,.34)" : "rgba(34,29,19,.17)";
      ctx.lineWidth = li % 4 === 3 ? 1.4 : 1;
      ctx.beginPath();
      for (const s of contourSegments(grid, L)) {
        ctx.moveTo(s.x1 * W, s.y1 * H);
        ctx.lineTo(s.x2 * W, s.y2 * H);
      }
      ctx.stroke();
    }

    // 3) the fall field: arrows point downhill, length by slope
    for (const a of fallField(grid, 3)) {
      const x = a.u * W, y = a.v * H;
      if (a.slopePct < 0.5) {
        ctx.fillStyle = "rgba(34,29,19,.22)";
        ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fill();
        continue;
      }
      const len = 6 + Math.min(10, a.slopePct * 2.4);
      const ex = x + a.dirU * len, ey = y + a.dirV * len;
      ctx.strokeStyle = "rgba(34,29,19,.5)";
      ctx.fillStyle = "rgba(34,29,19,.5)";
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      const ang = Math.atan2(a.dirV, a.dirU);
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - 4.6 * Math.cos(ang - 0.45), ey - 4.6 * Math.sin(ang - 0.45));
      ctx.lineTo(ex - 4.6 * Math.cos(ang + 0.45), ey - 4.6 * Math.sin(ang + 0.45));
      ctx.fill();
    }

    // 4) slope % labels on a sparser lattice, only where it matters
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    for (const a of fallField(grid, 6)) {
      if (a.slopePct < 1) continue;
      const x = a.u * W, y = a.v * H - 7;
      ctx.fillStyle = "rgba(244,248,242,.75)";
      ctx.fillRect(x - 11, y - 9, 22, 12);
      ctx.fillStyle = "rgba(34,29,19,.72)";
      ctx.fillText(a.slopePct.toFixed(1), x, y + 1);
    }
    staticRef.current = off;
  }, [grid, pin, W, H]);

  // ---- composite: static book + animated read line + ball + pin ----
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !grid) return;
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    let stop = false;
    const draw = (t) => {
      if (stop) return;
      ctx.clearRect(0, 0, W, H);
      if (staticRef.current) ctx.drawImage(staticRef.current, 0, 0);
      if (read) {
        ctx.save();
        ctx.lineWidth = 3.6;
        ctx.lineCap = "round";
        ctx.setLineDash([10, 9]);
        ctx.lineDashOffset = -t * 0.05;
        ctx.strokeStyle = "rgba(245,189,37,.95)";
        ctx.shadowColor = "rgba(34,29,19,.4)";
        ctx.shadowBlur = 3;
        ctx.beginPath();
        read.points.forEach((p, i) => {
          const x = p.u * W, y = p.v * H;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }
      if (ball) {
        ctx.fillStyle = "#fff"; ctx.strokeStyle = "rgba(34,29,19,.55)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(ball.u * W, ball.v * H, 8.5, 0, 7); ctx.fill(); ctx.stroke();
      }
      if (pin) {
        ctx.strokeStyle = "#221D13"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(pin.u * W, pin.v * H); ctx.lineTo(pin.u * W, pin.v * H - 27); ctx.stroke();
        ctx.fillStyle = "#F5BD25";
        ctx.beginPath(); ctx.moveTo(pin.u * W, pin.v * H - 27); ctx.lineTo(pin.u * W + 16, pin.v * H - 21); ctx.lineTo(pin.u * W, pin.v * H - 15); ctx.fill();
        ctx.fillStyle = "#221D13";
        ctx.beginPath(); ctx.arc(pin.u * W, pin.v * H, 4.6, 0, 7); ctx.fill();
      }
      rafRef.current = requestAnimationFrame(draw);
    };
    rafRef.current = requestAnimationFrame(draw);
    return () => { stop = true; cancelAnimationFrame(rafRef.current); };
  }, [grid, ball, pin, read, W, H]);

  const tap = (e) => {
    const cv = canvasRef.current;
    if (!cv || !grid) return;
    const rect = cv.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    if (placing === "pin") { setPin({ u, v }); setPlacing("ball"); }
    else setBall({ u, v });
  };

  if (!grid) return <div className="viewport vp-empty"><p className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>No lidar for this green yet.</p></div>;

  return (
    <div className="greenwrap">
      {read && (
        <div className="greenread">
          <b>{read.distanceFt} ft</b>
          <span>{read.slope === "flat" ? "level" : `${read.slope} ${Math.abs(read.elevationChangeFt)} ft`}</span>
          <span>{read.breaks === "straight" ? "dead straight" : `breaks ${read.breaks}`}</span>
          {grid.slopeSummary?.tierLikely && <span>tiered green</span>}
        </div>
      )}
      <canvas ref={canvasRef} className="greencanvas" onClick={tap} />
      <div className="greenlegend">
        <span>arrows fall downhill · numbers are slope %</span>
        <button className="honorbtn" style={{ marginLeft: "auto", padding: "4px 10px", fontSize: 11 }}
          onClick={() => setPlacing(placing === "pin" ? "ball" : "pin")}>
          {placing === "pin" ? "Tap to set the pin" : "Move pin"}
        </button>
      </div>
      <div className="attr">Hole {holeNumber} green · tap to place your ball · Data by GolfKit · lidar: USGS 3DEP</div>
    </div>
  );
}
